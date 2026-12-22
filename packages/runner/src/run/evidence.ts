import { hash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { decodeLines } from '@ascendo/adapter/evidence';
import { settleAll } from '@ascendo/adapter/settle';
import type { BlobPart, CallRecord, Dispatch, ServerTool, TraceEvent } from '@ascendo/core';
import type { HarnessSessions, History, SessionLogs } from '@ascendo/core/harness';
import type { JsonValue, Writable } from 'type-fest';
import { z } from 'zod';

import type { AgentResult } from './agent/index.ts';
import { StoredActivity, StoredEvent } from './events.ts';
import { BLOBS, EVENTS, MANIFEST } from './evidence-files.ts';
import type { PathMap } from './history/index.ts';
import { skillsOf } from './invoked.ts';
import { forEachInPool } from './pool/index.ts';
import { ResponseBlock } from './servers/tools/parse.ts';

/** The thread histories of a Session beside its raw log. */
const HISTORIES = 'histories';

const Value = z.json();
const Call = z.strictObject({
	attempt: z.int().positive(),
	dispatch: z.int().positive(),
	returned: z.int().positive(),
	toolUseId: z.string().exactOptional(),
	threadId: z.string().exactOptional(),
	input: Value,
	result: z.discriminatedUnion('type', [
		z.strictObject({ type: z.literal('text'), text: z.string() }),
		z.strictObject({ type: z.literal('error'), text: z.string() }),
		z.strictObject({ type: z.literal('structured'), value: Value }),
		z.strictObject({
			type: z.literal('blocks'),
			content: z.array(ResponseBlock),
		}),
	]),
}) satisfies z.ZodType<CallRecord<JsonValue, JsonValue>>;

const Manifest = z.strictObject({
	main: z.string().exactOptional(),
	activity: StoredActivity,
	skills: z.array(
		z.strictObject({
			plugin: z.string().exactOptional(),
			name: z.string(),
			threadId: z.string().exactOptional(),
		}),
	),
	calls: z.record(z.string(), z.record(z.string(), z.array(Call))),
});

interface CapturedSession extends Pick<AgentResult, 'raw' | 'outcome' | 'calls'> {
	/** The directory of the raw logs of the entry. */
	readonly logs: string;
}

interface Capture extends Pick<HarnessSessions, 'normalize'> {
	readonly scrub: PathMap;
}

/**
 * Write the same portable evidence for an Attempt and a Recording. The Harness reads its own formats
 * here once. Its thread histories stay with the raw logs for debugging.
 */
export async function writeEvidence(
	staging: string,
	{ raw, logs, outcome: { main, histories, invoked }, calls }: CapturedSession,
	{ normalize, scrub }: Capture,
) {
	const directory = join(logs, HISTORIES);
	// An interrupted Session can have left more histories at the same path.
	await rm(directory, { recursive: true, force: true });
	await mkdir(directory, { recursive: true });
	await forEachInPool(histories.entries(), async ([index, { text }]) => {
		await writeFile(join(directory, `${index}.jsonl`), text);
	});

	const scrubbed: History[] = [];
	for (const history of histories) {
		scrubbed.push({ ...history, text: scrub(history.text) });
	}

	const log = await readFile(raw, 'utf8');
	const session: Writable<SessionLogs> = {
		log: scrub(log),
		histories: scrubbed,
	};
	if (typeof main === 'string') session.main = main;

	const { events, threads, gaps, blobs } = normalize(session, toolsOf(calls).toArray());
	const manifest = scrub(
		JSON.stringify({ main, activity: { threads, gaps }, skills: skillsOf(invoked), calls }),
	);
	if (blobs.size > 0) await mkdir(join(staging, BLOBS));
	await settleAll([
		writeFile(
			join(staging, EVENTS),
			events.map(event => `${JSON.stringify(event)}\n`).join(''),
		),
		writeFile(join(staging, MANIFEST), manifest),
		forEachInPool(blobs, async ([path, bytes]) => {
			await writeFile(join(staging, path), bytes);
		}),
	]);
}

/** Each Tool that the Session got, also one without a call. */
function toolsOf(calls: AgentResult['calls']) {
	return Object.entries(calls)
		.values()
		.flatMap(([server, listing]) =>
			Object.keys(listing)
				.values()
				.map(tool => ({ server, tool }) satisfies ServerTool),
		);
}

/**
 * The stored view of one Session. A Grader reads the paths of this machine through `restore`. A Judge
 * reads the placeholders, so that its key is the same on every machine.
 */
export async function readEvidence(directory: string, restore: PathMap = text => text) {
	const [stored, storedEvents] = await Promise.all([
		readFile(join(directory, MANIFEST), 'utf8'),
		readFile(join(directory, EVENTS), 'utf8'),
	]);
	const value: unknown = JSON.parse(restore(stored));
	let manifest: z.infer<typeof Manifest>;
	let events: TraceEvent[];
	try {
		manifest = Manifest.parse(value);
		events = decodeLines(restore(storedEvents), line =>
			locateBlobs(directory, StoredEvent.parse(line)),
		);
	} catch (error) {
		throw new TypeError('Invalid Session evidence.', { cause: error });
	}

	const { activity, calls, ...identity } = manifest;
	const dispatches: Dispatch[] = [];
	for (const [server, listing] of Object.entries(calls)) {
		for (const [tool, records] of Object.entries(listing)) {
			for (const call of records) dispatches.push({ ...call, server, tool });
		}
	}

	return {
		...identity,
		calls,
		dispatches,
		activity: { ...activity, events },
		/** Covers what the Store holds of the events. An event covers the digest of each blob. */
		digest: hash('sha256', storedEvents),
	};
}

/** The Store can move. It thus keeps each path relative to the entry. */
function locateBlobs(directory: string, event: TraceEvent): TraceEvent {
	switch (event.kind) {
		case 'content':
			return event.content.type === 'blob'
				? { ...event, content: locate(directory, event.content) }
				: event;
		case 'completion':
			return typeof event.output === 'undefined'
				? event
				: {
						...event,
						output: event.output.map(part =>
							part.type === 'blob' ? locate(directory, part) : part,
						),
					};
		case 'request':
		case 'agent':
			return event;
	}
}

function locate(directory: string, part: BlobPart) {
	return { ...part, path: join(directory, part.path) } satisfies BlobPart;
}
