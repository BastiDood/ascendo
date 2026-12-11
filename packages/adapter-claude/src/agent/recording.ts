import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import {
	locationsOf,
	restore,
	scrubRecording,
	type PluginRoot,
	type Spell,
} from '@ascendo/core/adapter';

import { configOf, PROJECT } from '#session/index.ts';

/** The directories of a session that its session file names. */
interface SessionPlace {
	readonly invocation: string;
	readonly home: string;
	readonly cwd: string;
	readonly plugins: readonly PluginRoot[];
	readonly spell: Spell;
}

/** The session whose transcript Claude Code stored below the config directory of its home. */
interface RecordingSource extends SessionPlace {
	readonly session: string;
}

/** The session file without the locations of this machine, so that a recording is portable. */
export async function readRecording({
	invocation,
	home,
	cwd,
	session,
	plugins,
	spell,
}: RecordingSource) {
	const text = await readFile(pathOf(home, session), 'utf8');
	return scrubRecording(text, locationsOf({ invocation, cwd, home, session }, plugins, spell));
}

/**
 * Writes the recording into the home of the session under a new session ID, so that every run that
 * continues the recording forks its own session. Returns that ID.
 */
export async function restoreRecording(
	recording: string,
	{ invocation, home, cwd, plugins, spell }: SessionPlace,
) {
	const session = crypto.randomUUID();
	const file = pathOf(home, session);
	await mkdir(dirname(file), { recursive: true });
	await writeFile(
		file,
		restore(recording, locationsOf({ invocation, cwd, home, session }, plugins, spell)),
	);

	return session;
}

function pathOf(home: string, session: string) {
	return join(configOf(home), 'projects', PROJECT, `${session}.jsonl`);
}
