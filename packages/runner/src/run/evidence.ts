import { hash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { once, settleAll, settledValue } from '@ascendo/adapter/settle';
import type {
	CallRecord,
	NativeSources,
	NativeTranscript,
	Dispatch,
	ServerTool,
} from '@ascendo/core';
import type PQueue from 'p-queue';
import type { JsonValue } from 'type-fest';
import { z } from 'zod';

import type { AgentResult } from './agent/index.ts';
import { replaceLocations, type Locations } from './history/index.ts';
import { skillsOf } from './invoked.ts';
import { forEachInPool } from './pool/index.ts';
import { ResponseBlock } from './servers/tools/parse.ts';

const LOG = 'log.jsonl';
const MANIFEST = 'evidence.json';
const TRANSCRIPTS = 'transcripts';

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
	histories: z.array(
		z.strictObject({ id: z.string(), inherited: z.int().nonnegative().exactOptional() }),
	),
	skills: z.array(
		z.strictObject({
			plugin: z.string().exactOptional(),
			name: z.string(),
			threadId: z.string().exactOptional(),
		}),
	),
	calls: z.record(z.string(), z.record(z.string(), z.array(Call))),
});

/** Write the same portable evidence for an Attempt and a Recording. The resume file has its own escaping rules. */
export async function writeEvidence(
	staging: string,
	{
		raw,
		outcome: { main, histories, invoked },
		calls,
	}: Pick<AgentResult, 'raw' | 'outcome' | 'calls'>,
	locations: Locations,
) {
	const directory = join(staging, TRANSCRIPTS);
	const [read, created] = await Promise.allSettled([readFile(raw, 'utf8'), mkdir(directory)]);
	settledValue(created);

	const log = settledValue(read);
	const manifest = {
		main,
		histories: histories.map(({ id, inherited }) => ({ id, inherited })),
		skills: skillsOf(invoked),
		calls,
	};
	await settleAll([
		writeFile(join(staging, LOG), replaceLocations(log, locations)),
		writeFile(join(staging, MANIFEST), replaceLocations(JSON.stringify(manifest), locations)),
		forEachInPool(histories.entries(), async ([index, { text }]) => {
			await writeFile(join(directory, `${index}.jsonl`), replaceLocations(text, locations));
		}),
	]);
}

/** Readers share one pending read and one decoded collection per source for the lifetime of the Run. */
export async function readEvidence(queue: PQueue, directory: string) {
	const text = await readFile(join(directory, MANIFEST), 'utf8');
	const value: unknown = JSON.parse(text);
	let manifest: z.infer<typeof Manifest>;
	try {
		manifest = Manifest.parse(value);
	} catch (error) {
		throw new TypeError('Invalid Session evidence.', { cause: error });
	}

	const { histories, calls, skills, ...identity } = manifest;
	const dispatches: Dispatch[] = [];
	const tools: ServerTool[] = [];
	for (const [server, listing] of Object.entries(calls)) {
		for (const [tool, records] of Object.entries(listing)) {
			tools.push({ server, tool });
			for (const call of records) dispatches.push({ ...call, server, tool });
		}
	}

	const sources = histories.map((history, index) => {
		const path = join(directory, TRANSCRIPTS, `${index}.jsonl`);
		return { history, path, contents: source(path) };
	});
	const log = source(join(directory, LOG));
	return { open, calls, skills, dispatches, tools, transcripts };

	async function transcripts() {
		return await Promise.all(
			sources.map(async ({ history, path, contents }) => {
				const digest = hash('sha256', await contents());
				return { history, path, digest };
			}),
		);
	}

	function open<Entry>(decode: (value: unknown) => Entry) {
		const readLog = reader(log);
		const transcripts = new Map<string, NativeTranscript<Entry>>();
		for (const { history, contents } of sources) {
			const { id } = history;
			if (transcripts.has(id)) throw new TypeError(`Repeated transcript \`${id}\`.`);
			transcripts.set(id, {
				...history,
				read: reader(contents),
			});
		}

		return {
			...identity,
			transcripts,
			log: readLog,
			async read({ source, line }) {
				const entries =
					source.kind === 'log'
						? await readLog()
						: await transcripts.get(source.id)?.read();
				const entry = entries?.[line - 1];
				if (typeof entry === 'undefined') {
					throw new RangeError('No native entry at this position.');
				}
				return entry;
			},
		} satisfies NativeSources<Entry>;

		function reader(contents: () => Promise<string>) {
			return once(async () => {
				const text = await contents();
				const entries: Entry[] = [];
				for (const line of text.split('\n')) {
					if (line === '') continue;

					const value: unknown = JSON.parse(line);
					entries.push(decode(value));
				}
				return Object.freeze(entries);
			});
		}
	}

	function source(path: string) {
		return once(async () => await queue.add(async () => await readFile(path, 'utf8')));
	}
}
