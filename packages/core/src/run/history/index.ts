import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { Writable } from 'type-fest';
import { z } from 'zod';

import { digestPaths } from '#run/digest/index.ts';
import { readJson, replaceDirectory, writeJson } from '#run/files.ts';
import { ObservedDigests, StoredPessimization } from '#run/generation.ts';
import type { Pessimization } from '#run/observe/index.ts';
import { Totals } from '#run/session.ts';
import {
	hasDatabases,
	hasWorkspace,
	workspaceOf,
	WORLD_STATE,
	writeWorldState,
	type WorldState,
} from '#run/snapshot.ts';

import { scrub, type Aliases, type Location, type Locations } from './scrub.ts';

const Meta = z.strictObject({
	/** The harness versions that recorded the turn and the turns that it continues. */
	versions: z.tuple([z.string()], z.string()).readonly(),
	recordedAt: z.string(),
	/** What the recorded session reported, which every session that resumes the recording reports again. */
	carried: Totals,
	/** What the recording session observed of its plugins, which the lookup of its generation checks. */
	observed: ObservedDigests,
	/** Each plugin that the recording session observed whole. Each entry gives the reason. It also gives the call when a call caused it. */
	pessimized: z.array(StoredPessimization).readonly(),
});
type RecordingMeta = z.infer<typeof Meta>;

const SESSION = 'session.jsonl';

export interface Recording {
	readonly directory: string;
	/** Covers the recording itself, so that a run that resumes a new recording runs again. */
	readonly digest: string;
	/** The harness versions that recorded the turn and the turns that it continues. */
	readonly versions: readonly [string, ...string[]];
	/** The totals that a session resuming the recording starts from. */
	readonly carried: Totals;
	/** What the recording session observed of its plugins, which every session that resumes it also depends on. */
	readonly observed: ObservedDigests;
	/** Each plugin that the recording session observed whole. Every session that resumes it warns about them. */
	readonly pessimized: readonly Pessimization[];
	/** Git keeps no empty directory, so a clone has no `workspace/` for a turn that left no files. */
	readonly workspace?: string;
}

/** The `meta.json` of the recording in `directory`; absent when it is missing or unreadable. */
export async function readRecordingMeta(directory: string) {
	return await readJson(join(directory, 'meta.json'), Meta);
}

/**
 * The recording of a generation, absent for a new generation. A recording that misses the database
 * of a server is stale, so that the turn records again instead of failing mid-run. Git keeps no empty
 * `databases/` for a suite without servers. A stale recording is never digested.
 */
export async function openRecording(
	directory: string,
	meta: RecordingMeta | undefined,
	servers: readonly string[],
) {
	if (typeof meta === 'undefined') return;

	if (await hasDatabases(directory, servers)) return await recordingAt(directory, meta);
}

export interface RecordedTurn extends WorldState {
	readonly meta: RecordingMeta;
	/** The session of the turn, which the harness already scrubbed of the locations of this machine. */
	readonly recording: string;
}

/** Replaces the recording as a whole, so that an interrupted turn leaves the old recording. */
export async function replaceRecording(
	directory: string,
	fill: (staging: string) => Promise<RecordingMeta>,
) {
	const meta = await replaceDirectory(directory, fill);
	return await recordingAt(directory, meta);
}

async function recordingAt(
	directory: string,
	{ versions, carried, observed, pessimized }: RecordingMeta,
) {
	const [workspace, digest] = await Promise.all([
		hasWorkspace(directory),
		digestPaths(directory, [SESSION, ...WORLD_STATE]),
	]);

	const recording: Writable<Recording> = {
		directory,
		digest,
		versions,
		carried,
		observed,
		pessimized,
	};
	if (workspace) recording.workspace = workspaceOf(directory);
	return recording;
}

export async function writeRecording(staging: string, { meta, recording, ...state }: RecordedTurn) {
	await Promise.all([
		writeFile(join(staging, SESSION), recording),
		writeJson(join(staging, 'meta.json'), meta),
		writeWorldState(staging, state),
	]);
}

/** A loaded plugin, which a stored session names by its directory. */
export interface PluginRoot {
	readonly name: string;
	readonly root: string;
}

/** The session of a recording, which the harness restores for each session that continues it. */
export async function readSession(directory: string) {
	return await readFile(join(directory, SESSION), 'utf8');
}

export { restore, scrub, type Aliases, type Location, type Locations } from './scrub.ts';

/** The other spellings of a path, by kind. */
export type Spell = (path: string) => Aliases;

interface LocationPaths {
	readonly cwd: string;
	readonly home: string;
	/** Where the harness keeps its state, when that is outside `home`. */
	readonly state?: string;
	readonly session?: string;
}

/** How a harness writes the directories of its sessions. */
export interface SessionSpelling {
	/**
	 * The other spellings in which the harness writes a path, so that `scrub` finds the path in each
	 * one. Every path gets the same kinds on every system, so that a recording restores anywhere.
	 */
	readonly spell: Spell;
	/** Where the harness keeps the state of a session outside its home, such as `CODEX_HOME`. Absent when the home holds it. */
	readonly stateDirectory?: (home: string) => string;
}

/** The locations of a session of a harness. They include its state directory when it has one. */
export function sessionLocations(
	{ cwd, home }: Pick<LocationPaths, 'cwd' | 'home'>,
	plugins: readonly PluginRoot[],
	{ spell, stateDirectory }: SessionSpelling,
) {
	const paths: Writable<LocationPaths> = { cwd, home };
	if (typeof stateDirectory !== 'undefined') paths.state = stateDirectory(home);
	return locationsOf(paths, plugins, spell);
}

/** The locations with the aliases that `spell` gives each one. */
export function locationsOf(
	{ cwd, home, state, session }: LocationPaths,
	plugins: readonly PluginRoot[],
	spell: Spell,
) {
	const locations: Writable<Locations> = {
		cwd: locate(cwd, spell),
		home: locate(home, spell),
		plugins: Object.fromEntries(plugins.map(({ name, root }) => [name, locate(root, spell)])),
	};
	if (typeof state !== 'undefined') locations.state = locate(state, spell);
	if (typeof session !== 'undefined') locations.session = session;
	return locations;
}

function locate(path: string, spell: Spell) {
	return { path, aliases: spell(path) } satisfies Location;
}

/**
 * The pessimizations with each call scrubbed of the locations. A call can hold a path that it escapes
 * itself, such as one in a string of a script. The scrub of the call text finds that path. The scrub
 * of the stored JSON misses it, since the JSON escapes it again.
 */
export function scrubbedCalls(pessimized: readonly Pessimization[], locations: Locations) {
	const scrubbed: Pessimization[] = [];
	for (const pessimization of pessimized) {
		const { call } = pessimization;
		scrubbed.push(
			typeof call === 'undefined'
				? pessimization
				: { ...pessimization, call: scrub(call, locations) },
		);
	}
	return scrubbed;
}
