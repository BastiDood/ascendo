import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { locationsOf, restore, scrubRecording } from '@ascendo/adapter/recording';
import { AscendoError } from '@ascendo/core';
import type { PluginRoot } from '@ascendo/core/harness';

import { spell } from '#spellings.ts';

import type { Rollout } from './rollouts.ts';

/** The directories of a session that its rollout names. */
export interface SessionPlace {
	readonly invocation: string;
	readonly home: string;
	/** `CODEX_HOME`, which is outside `home`. */
	readonly codexHome: string;
	readonly cwd: string;
	readonly plugins: readonly PluginRoot[];
}

/** The thread whose rollout Codex stored below `sessions/` of `CODEX_HOME`. */
interface RecordingSource extends SessionPlace {
	readonly thread: string;
}

/** A completed turn always leaves its rollout. A missing one therefore means that Codex changed where it keeps them. */
export class MissingRolloutError extends AscendoError {
	override readonly name = 'MissingRolloutError';

	constructor(thread: string) {
		super(`Codex stored no rollout of the thread \`${thread}\`.`);
	}
}

/** The rollout of the thread without the locations of this machine. A recording is therefore portable. */
export function recordingOf(rollouts: readonly Rollout[], { thread, ...place }: RecordingSource) {
	// Codex finds the rollout of a thread by the thread ID at the end of its name.
	const rollout = rollouts.find(({ name }) => name.endsWith(`-${thread}.jsonl`));
	if (typeof rollout === 'undefined') throw new MissingRolloutError(thread);

	return scrubRecording(rollout.text, locationsIn(place, thread));
}

/**
 * Writes the recording into the home of the session as the rollout of a new thread, so that every
 * run that continues the recording resumes its own thread. Codex finds a rollout by the thread ID at
 * the end of its name. It appends the lines of the turn to that rollout. Returns that ID and the
 * rollout as written.
 */
export async function restoreRecording(recording: string, place: SessionPlace) {
	const thread = crypto.randomUUID();
	const now = Temporal.Now.plainDateTimeISO();
	const day = join(
		place.codexHome,
		'sessions',
		String(now.year),
		String(now.month).padStart(2, '0'),
		String(now.day).padStart(2, '0'),
	);
	const stamp = now.toString({ smallestUnit: 'second' }).replaceAll(':', '-');

	const restored = {
		name: `rollout-${stamp}-${thread}.jsonl`,
		text: restore(recording, locationsIn(place, thread)),
	} satisfies Rollout;
	await mkdir(day, { recursive: true });
	await writeFile(join(day, restored.name), restored.text);

	return { thread, restored };
}

/** The locations that a rollout names, `CODEX_HOME` with the plugins that Codex installed below it among them. */
export function locationsIn(
	{ invocation, home, codexHome, cwd, plugins }: SessionPlace,
	session: string,
) {
	return locationsOf({ invocation, cwd, home, state: codexHome, session }, plugins, spell);
}
