import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { AscendoError, locationsOf, restore, scrub, type PluginRoot } from '@ascendo/core/adapter';

import { spell } from '#spellings.ts';

/** The directories of a session that its rollout names. */
interface SessionPlace {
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

/** A completed turn always leaves its rollout, so a missing one means that Codex changed where it keeps them. */
export class MissingRolloutError extends AscendoError {
	override readonly name = 'MissingRolloutError';

	constructor(thread: string) {
		super(`Codex stored no rollout of the thread ${thread}.`);
	}
}

/** The rollout without the locations of this machine, so that a recording is portable. */
export async function readRecording({ thread, ...place }: RecordingSource) {
	const sessions = join(place.codexHome, 'sessions');
	const entries = await readdir(sessions, { recursive: true });
	const rollout = entries.find(entry => entry.endsWith(`-${thread}.jsonl`));
	if (typeof rollout === 'undefined') throw new MissingRolloutError(thread);

	const text = await readFile(join(sessions, rollout), 'utf8');
	return scrub(text, locationsIn(place, thread));
}

/**
 * Writes the recording into the home of the session as the rollout of a new thread, so that every
 * run that continues the recording resumes its own thread. Codex finds a rollout by the thread ID at
 * the end of its name. Returns that ID.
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

	await mkdir(day, { recursive: true });
	await writeFile(
		join(day, `rollout-${stamp}-${thread}.jsonl`),
		restore(recording, locationsIn(place, thread)),
	);

	return thread;
}

/** The locations that a rollout names, `CODEX_HOME` with the plugins that Codex installed below it among them. */
export function locationsIn({ home, codexHome, cwd, plugins }: SessionPlace, session: string) {
	return locationsOf({ cwd, home, state: codexHome, session }, plugins, spell);
}
