import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { readLines } from '@ascendo/adapter/lines';
import type { PathMap } from '@ascendo/adapter/locations';
import { copyRedacted } from '@ascendo/adapter/redact';
import { settleAll } from '@ascendo/adapter/settle';
import type { ServerTool } from '@ascendo/core';
import type {
	HarnessSessions,
	HistoryLog,
	History,
	SessionLogs,
	SessionRecord,
} from '@ascendo/core/harness';
import type { Writable } from 'type-fest';

import { filesOf } from '#evidence/index.ts';
import { forEachInPool } from '#pool/index.ts';
import type { AgentResult } from '#run/conversation/send/launch/agent.ts';
import type { Redaction } from '#run/privacy/index.ts';
import { copyFiles, writeDatabases, type WorldState } from '#snapshots/index.ts';

import { scrubbedNames, scrubbedCalls, scrubRecord, scrubThread } from './scrub.ts';
import { TranscriptBuilder } from './transcript/index.ts';
import { hasGitFile, writtenPaths } from './written.ts';

/** The thread histories of a Session beside its raw log. */
const HISTORIES = '+histories';

interface CapturedSession
	extends Pick<AgentResult, 'raw' | 'session' | 'outcome' | 'calls' | 'changes'>, WorldState {
	/** The kept history of each thread. */
	readonly histories: readonly History[];
}

interface Capture extends Pick<HarnessSessions, 'normalize'> {
	readonly redaction: Pick<Redaction, 'directories' | 'identifiers' | 'scrub'>;
	/** Sees each record of the Harness. */
	readonly observe: (record: SessionRecord) => void;
}

/**
 * Keeps the history of each thread with the raw log. The home of the session goes away. Returns the
 * histories with their new files.
 */
export async function keepHistories(
	logs: string,
	credential: string,
	histories: readonly History[],
) {
	const directory = join(logs, HISTORIES);
	await mkdir(directory, { recursive: true });
	const kept = histories.map(history => ({
		from: history.file,
		history: { ...history, file: join(directory, `${history.id}.jsonl`) },
	}));
	await forEachInPool(kept, async ({ from, history: { file } }) => {
		await copyRedacted({ from, to: file }, credential);
	});
	return kept.map(({ history }) => history);
}

/**
 * Write everything that grades a session. The Harness reads its own formats here once. Returns where
 * each part is, the known gaps, and whether it holds a Git file.
 */
export async function writeEvidence(
	staging: string,
	{
		raw,
		session: described,
		histories,
		outcome: { main, invoked },
		calls,
		changes,
		workspace,
		worlds,
	}: CapturedSession,
	{ normalize, redaction: { directories, identifiers, scrub }, observe }: Capture,
) {
	const session: Writable<SessionLogs> = {
		log: mappedLines.bind(null, raw, directories),
		histories: histories.map(({ id, file, inherited }) => {
			const history: Writable<HistoryLog> = {
				id,
				lines: mappedLines.bind(null, file, directories),
			};
			if (typeof inherited !== 'undefined') history.inherited = inherited;
			return history;
		}),
	};
	if (typeof main !== 'undefined') session.main = main;

	const parts = filesOf(staging);
	const builder = new TranscriptBuilder();
	const { threads, gaps } = await normalize(session, toolsOf(calls).toArray(), {
		record(rawRecord) {
			const record = scrubRecord(rawRecord, identifiers);
			observe(record);
			builder.add(record);
		},
		// No inline file stays in memory.
		async blob(path, bytes) {
			await mkdir(parts.blobs, { recursive: true });
			await writeFile(join(dirname(parts.blobs), path), bytes);
		},
	});

	const { transcript, agents } = builder.finish({
		main,
		threads: threads.map(thread => scrubThread(thread, identifiers)),
		invoked: scrubbedNames(invoked, scrub),
		calls: scrubbedCalls(calls, scrub),
	});
	const written = writtenPaths(changes);
	await settleAll([
		writeFile(
			parts.transcript,
			transcript.values().map(step => `${JSON.stringify(step)}\n`),
		),
		writeDatabases(parts.databases, worlds),
		copyFiles(workspace, parts.workspace, written),
		writeFile(
			parts.manifest,
			JSON.stringify({
				session: { ...described, errors: described.errors.map(scrub) },
				main,
				servers: Object.keys(calls),
				agents,
				gaps,
			}),
		),
	]);
	return { ...parts, gaps, hasGitFile: hasGitFile(written) };
}

/** Each Tool that the Session got. This includes a Tool without a call. */
function toolsOf(calls: AgentResult['calls']) {
	return Object.entries(calls)
		.values()
		.flatMap(([server, listing]) =>
			Object.keys(listing)
				.values()
				.map(tool => ({ server, tool }) satisfies ServerTool),
		);
}

async function* mappedLines(file: string, map: PathMap) {
	for await (const line of readLines(file)) yield map(line);
}
