import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { Writable } from 'type-fest';
import { z } from 'zod';

import { digestPaths } from '#run/digest/index.ts';
import { readJson, replaceDirectory, writeJson } from '#run/files.ts';
import { Totals } from '#run/session.ts';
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
	harness: z.string(),
	recordedAt: z.string(),
	/** What the recorded session reported, which every session that resumes the recording reports again. */
	carried: Totals,
});
type RecordingMeta = z.infer<typeof Meta>;

const SESSION = 'session.jsonl';

export interface Recording {
	readonly directory: string;
	/** Covers the recording itself, so that a run that resumes a new recording runs again. */
	readonly digest: string;
	/** The totals that a session resuming the recording starts from. */
	readonly carried: Totals;
	/** Git keeps no empty directory, so a clone has no `workspace/` for a turn that left no files. */
	readonly workspace?: string;
}

/**
 * A recording that misses the database of a server, or whose `meta.json` is unreadable or from an
 * older layout, is stale, so that the turn records again instead of failing mid-run. Git keeps no empty
 * `databases/` for a suite without servers. A stale recording is never digested.
 */
export async function readRecording(directory: string, servers: readonly string[]) {
	const meta = await readJson(join(directory, 'meta.json'), Meta);
	if (typeof meta === 'undefined') return;

	if (await hasDatabases(directory, servers)) return await recordingAt(directory, meta.carried);
}

export interface RecordedTurn extends WorldState {
	readonly meta: RecordingMeta;
	/** The session file that the turn left in the config directory. */
	readonly session: string;
	readonly locations: Locations;
}

/** Replaces the recording as a whole, so that an interrupted turn leaves the old recording. */
export async function replaceRecording(
	directory: string,
	fill: (staging: string) => Promise<RecordingMeta>,
) {
	const { carried } = await replaceDirectory(directory, fill);
	return await recordingAt(directory, carried);
}

export async function writeRecording(
	staging: string,
	{ meta, session, locations, ...state }: RecordedTurn,
) {
	const text = await readFile(session, 'utf8');
	await Promise.all([
		writeFile(join(staging, SESSION), scrub(text, locations)),
		writeJson(join(staging, 'meta.json'), meta),
		writeWorldState(staging, state),
	]);
}

export interface RestoreTarget {
	readonly config: string;
	readonly project: string;
	readonly cwd: string;
	readonly plugins: readonly PluginRoot[];
}

/** A loaded plugin, which a stored session names by its directory. */
export interface PluginRoot {
	readonly name: string;
	readonly root: string;
}

/** A new session ID for each restore, so that every run that resumes the recording forks its own session. */
export async function restoreSession(
	directory: string,
	{ config, project, cwd, plugins }: RestoreTarget,
) {
	const session = crypto.randomUUID();
	const target = join(config, 'projects', project);
	const [text] = await Promise.all([
		readFile(join(directory, SESSION), 'utf8'),
		mkdir(target, { recursive: true }),
	]);
	await writeFile(
		join(target, `${session}.jsonl`),
		restore(text, locationsOf({ cwd, config, session }, plugins)),
	);

	return session;
}

export { scrub, type Locations } from './scrub.ts';

export function locationsOf(
	{ cwd, config, session }: Omit<Locations, 'plugins'>,
	plugins: readonly PluginRoot[],
) {
	const locations: Writable<Locations> = {
		cwd,
		config,
		plugins: Object.fromEntries(plugins.map(({ name, root }) => [name, root])),
	};
	if (typeof session !== 'undefined') locations.session = session;
	return locations;
}

async function recordingAt(directory: string, carried: Totals) {
	const [workspace, digest] = await Promise.all([
		hasWorkspace(directory),
		digestPaths(directory, [SESSION, ...WORLD_STATE]),
	]);

	const recording: Writable<Recording> = { directory, digest, carried };
	if (workspace) recording.workspace = workspaceOf(directory);
	return recording;
}
