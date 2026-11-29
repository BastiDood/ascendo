import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import {
	locationsOf,
	restore,
	scrub,
	type PluginRoot,
	type ResumeTarget,
} from '@ascendo/core/adapter';

import { configOf, PROJECT } from './session.ts';
import { spell } from './spellings.ts';

/** The session whose transcript Claude Code stored below the config directory of its home. */
interface RecordingSource {
	readonly home: string;
	readonly cwd: string;
	readonly session: string;
	readonly plugins: readonly PluginRoot[];
}

/** The session file without the locations of this machine, so that a recording is portable. */
export async function readRecording({ home, cwd, session, plugins }: RecordingSource) {
	const text = await readFile(pathOf(home, session), 'utf8');
	return scrub(text, locationsOf({ cwd, home, session }, plugins, spell));
}

/** A new session ID for each restore, so that every run that resumes the recording forks its own session. */
export async function resumeRecording(recording: string, { home, cwd, plugins }: ResumeTarget) {
	const session = crypto.randomUUID();
	const file = pathOf(home, session);
	await mkdir(dirname(file), { recursive: true });
	await writeFile(file, restore(recording, locationsOf({ cwd, home, session }, plugins, spell)));

	return session;
}

function pathOf(home: string, session: string) {
	return join(configOf(home), 'projects', PROJECT, `${session}.jsonl`);
}
