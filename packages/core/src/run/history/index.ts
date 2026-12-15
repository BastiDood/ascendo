import { cp, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

import type { Writable } from 'type-fest';
import { z } from 'zod';

import type { PluginRoot, Spell } from '#adapter/harness.ts';
import { digestPaths } from '#run/digest/index.ts';
import { readJson, replaceDirectory, writeJson } from '#run/files.ts';
import { ObservedDigests, StoredDisclosure, StoredPessimization } from '#run/generation.ts';
import type { Cause, Disclosure, Observed, Pessimization } from '#run/observe/index.ts';
import { Totals } from '#run/session.ts';
import { settleAll } from '#run/settle.ts';
import {
	hasDatabases,
	hasWorkspace,
	workspaceOf,
	WORLD_STATE,
	writeWorldState,
	type WorldState,
} from '#run/snapshot.ts';

import { replaceLocations, type Location, type Locations } from './scrub.ts';

const Meta = z.strictObject({
	/** The harness versions that recorded the turn and the turns that it continues. */
	versions: z.tuple([z.string()], z.string()).readonly(),
	recordedAt: z.string(),
	/** What the recorded session reported, which every session that resumes the recording reports again. */
	carried: Totals,
	/** The Plugin and handler dependencies checked at Generation lookup. */
	observed: ObservedDigests,
	/** Each plugin that the recording session observed whole. Each entry gives the reason. A call or a line of an output that caused it is its cause. */
	pessimized: z.array(StoredPessimization).readonly(),
	/** Each mention of scripts that `dangerouslyDeclaredReads` declares in the recording session. */
	disclosed: z.array(StoredDisclosure).readonly(),
});
type RecordingMeta = z.infer<typeof Meta>;

const SESSION = 'session.jsonl';
const RESUME_FILES = [SESSION, ...WORLD_STATE];

export interface Recording {
	readonly directory: string;
	/** Covers the recording itself, so that a run that resumes a new recording runs again. */
	readonly digest: string;
	/** The harness versions that recorded the turn and the turns that it continues. */
	readonly versions: readonly [string, ...string[]];
	/** The totals that a session resuming the recording starts from. */
	readonly carried: Totals;
	/** The Plugin and handler dependencies of the recorded Session. */
	readonly observed: ObservedDigests;
	/** Each plugin that the recording session observed whole. Every session that resumes it warns about them. */
	readonly pessimized: readonly Pessimization[];
	/** Each mention of declared scripts in the recording session. Every session that resumes it discloses them. */
	readonly disclosed: readonly Disclosure[];
	/** Git keeps no empty directory. A clone therefore has no `workspace/` for a turn that left no files. */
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
	staging: string,
	directory: string,
	fill: (staging: string) => Promise<RecordingMeta>,
) {
	const meta = await replaceDirectory(staging, directory, fill);
	return await recordingAt(directory, meta);
}

async function recordingAt(
	directory: string,
	{ versions, carried, observed, pessimized, disclosed }: RecordingMeta,
) {
	const [workspace, digest] = await Promise.all([
		hasWorkspace(directory),
		digestPaths(directory, RESUME_FILES),
	]);

	const recording: Writable<Recording> = {
		directory,
		digest,
		versions,
		carried,
		observed,
		pessimized,
		disclosed,
	};
	if (workspace) recording.workspace = workspaceOf(directory);
	return recording;
}

/**
 * Copies a recording to `directory`. The sessions that continue it resume the copy. They thus read
 * nothing of the store after the turn released its lock. `--refresh` of another invocation can then
 * replace the recording.
 */
export async function copyRecording(recording: Recording, directory: string) {
	// The additional evidence remains in the Store. Only the digested state can enter a continuation.
	await cp(recording.directory, directory, {
		recursive: true,
		filter: path =>
			dirname(path) !== recording.directory || RESUME_FILES.includes(basename(path)),
	});
	const copy: Writable<Recording> = { ...recording, directory };
	if (typeof recording.workspace !== 'undefined') copy.workspace = workspaceOf(directory);
	return copy;
}

export async function writeRecording(staging: string, { meta, recording, ...state }: RecordedTurn) {
	await settleAll([
		writeFile(join(staging, SESSION), recording),
		writeJson(join(staging, 'meta.json'), meta),
		writeWorldState(staging, state),
	]);
}

/** The session of a recording, which the harness restores for each session that continues it. */
export async function readSession(directory: string) {
	return await readFile(join(directory, SESSION), 'utf8');
}

export {
	replaceLocations,
	restore,
	scrubRecording,
	type Location,
	type Locations,
} from './scrub.ts';

interface LocationPaths {
	/** The temporary directory of the invocation, which holds every other location but the session ID. */
	readonly invocation: string;
	readonly cwd: string;
	readonly home: string;
	/** Where the harness keeps its state, when that is outside `home`. */
	readonly state?: string;
	readonly session?: string;
}

/** The locations with the aliases that `spell` gives each one. */
export function locationsOf(
	{ invocation, cwd, home, state, session }: LocationPaths,
	plugins: readonly PluginRoot[],
	spell: Spell,
) {
	const locations: Writable<Locations> = {
		invocation: locate(invocation, spell),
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
 * The pessimizations and the disclosures with the text of each cause scrubbed of the locations. A
 * call can hold a path that it escapes itself, such as one in a string of a script. Scrub each
 * distinct cause before serializing the metadata.
 */
export function scrubbedCauses(
	{ pessimized, disclosed }: Pick<Observed, 'pessimized' | 'disclosed'>,
	locations: Locations,
) {
	// A cause that pessimizes every plugin repeats once per plugin. Each distinct text is scrubbed once.
	const texts = new Map<string, string>();
	const scrubbed = {
		pessimized: new Array<Pessimization>(),
		disclosed: new Array<Disclosure>(),
	};
	for (const pessimization of pessimized) {
		scrubbed.pessimized.push(
			'cause' in pessimization
				? { ...pessimization, cause: scrubbedCause(pessimization.cause) }
				: pessimization,
		);
	}
	for (const disclosure of disclosed) {
		scrubbed.disclosed.push({ ...disclosure, cause: scrubbedCause(disclosure.cause) });
	}
	return scrubbed;

	function scrubbedCause({ kind, text }: Cause) {
		return {
			kind,
			text: texts.getOrInsertComputed(text, () => replaceLocations(text, locations)),
		};
	}
}
