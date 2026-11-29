import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import {
	locationsOf,
	restore,
	scrub,
	type PluginRoot,
	type ResumeTarget,
} from '@ascendo/core/adapter';

import { spell } from './spellings.ts';

/** Where a session stores its transcript below `CLAUDE_CONFIG_DIR`. */
interface SessionFile {
	readonly config: string;
	readonly project: string;
	readonly session: string;
}

interface RecordingSource extends SessionFile {
	readonly cwd: string;
	readonly plugins: readonly PluginRoot[];
}

/** The session file without the locations of this machine, so that a recording is portable. */
export async function readRecording({ cwd, plugins, ...file }: RecordingSource) {
	const text = await readFile(pathOf(file), 'utf8');
	return scrub(
		text,
		locationsOf({ cwd, config: file.config, session: file.session }, plugins, spell),
	);
}

/** A new session ID for each restore, so that every run that resumes the recording forks its own session. */
export async function resumeRecording(
	config: string,
	recording: string,
	{ id: project, cwd, plugins }: ResumeTarget,
) {
	const session = crypto.randomUUID();
	const file = pathOf({ config, project, session });
	await mkdir(join(config, 'projects', project), { recursive: true });
	await writeFile(
		file,
		restore(recording, locationsOf({ cwd, config, session }, plugins, spell)),
	);

	return session;
}

function pathOf({ config, project, session }: SessionFile) {
	return join(config, 'projects', project, `${session}.jsonl`);
}
