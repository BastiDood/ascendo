import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { Writable } from 'type-fest';
import { z } from 'zod';

import type { Arm } from '#run/arm.ts';
import { digestPaths } from '#run/digest/index.ts';
import { readJson, replaceDirectory, writeJson } from '#run/files.ts';
import {
	hasDatabases,
	hasWorkspace,
	workspaceOf,
	WORLD_STATE,
	writeWorldState,
	type WorldState,
} from '#run/snapshot.ts';

import { restore, scrub, type Locations } from './scrub.ts';

const Meta = z.strictObject({
	/** A recording with another session key is recorded again. */
	key: z.string(),
	harness: z.string(),
	recorded: z.string(),
});
type RecordingMeta = z.infer<typeof Meta>;

const SESSION = 'session.jsonl';

export interface RecordingKey {
	/** The directory of the conversation. */
	readonly conversation: string;
	readonly turn: string;
	readonly arm: Arm;
}

/** `+recordings/<turn>/<arm>/` beside the turns of a conversation, so that recordings are committed with the suite. */
export function recordingDirectory({ conversation, turn, arm }: RecordingKey) {
	return join(conversation, '+recordings', turn, arm);
}

export interface Recording {
	readonly directory: string;
	/** Covers the recording itself, so that a run that resumes a new recording runs again. */
	readonly digest: string;
	/** Git keeps no empty directory, so a clone has no `workspace/` for a turn that left no files. */
	readonly workspace?: string;
}

/**
 * A recording with another session key, one that misses the database of a server, or one whose
 * `meta.json` is unreadable or from an older layout is stale, so that the turn records again instead
 * of failing mid-run. Git keeps no empty `db/` for a suite without servers. A stale recording is never
 * digested.
 */
export async function readRecording(directory: string, servers: readonly string[], key: string) {
	const meta = await readJson(join(directory, 'meta.json'), Meta);
	if (meta?.key !== key) return;

	if (await hasDatabases(directory, servers)) return await recordingAt(directory);
}

export interface RecordedTurn extends WorldState {
	readonly meta: RecordingMeta;
	/** The session file that the turn left in the config directory. */
	readonly session: string;
	readonly locations: Locations;
}

export async function writeRecording(
	directory: string,
	{ meta, session, locations, ...state }: RecordedTurn,
) {
	await replaceDirectory(directory, async staging => {
		const text = await readFile(session, 'utf8');
		await Promise.all([
			writeFile(join(staging, SESSION), scrub(text, locations)),
			writeJson(join(staging, 'meta.json'), meta),
			writeWorldState(staging, state),
		]);
	});
	return await recordingAt(directory);
}

export interface RestoreTarget {
	readonly config: string;
	readonly project: string;
	readonly cwd: string;
	readonly plugin: string | undefined;
}

/** A new session ID for each restore, so that every run that resumes the recording forks its own session. */
export async function restoreSession(
	{ directory }: Recording,
	{ config, project, cwd, plugin }: RestoreTarget,
) {
	const session = crypto.randomUUID();
	const target = join(config, 'projects', project);
	const [text] = await Promise.all([
		readFile(join(directory, SESSION), 'utf8'),
		mkdir(target, { recursive: true }),
	]);
	await writeFile(
		join(target, `${session}.jsonl`),
		restore(text, locationsOf({ cwd, config, session }, plugin)),
	);

	return session;
}

export { scrub, type Locations } from './scrub.ts';

export function locationsOf(
	{ cwd, config, session }: Omit<Locations, 'plugin'>,
	plugin: string | undefined,
) {
	const locations: Writable<Locations> = { cwd, config };
	if (typeof plugin !== 'undefined') locations.plugin = plugin;
	if (typeof session !== 'undefined') locations.session = session;
	return locations;
}

async function recordingAt(directory: string) {
	const [workspace, digest] = await Promise.all([
		hasWorkspace(directory),
		digestPaths(directory, [SESSION, ...WORLD_STATE]),
	]);

	const recording: Writable<Recording> = { directory, digest };
	if (workspace) recording.workspace = workspaceOf(directory);
	return recording;
}
