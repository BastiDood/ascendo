import { constants, copyFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';

import type { ResumableHistory } from '@ascendo/core/harness';

import type { Rollout } from './rollouts.ts';

/**
 * Codex keys the prompt cache by the thread ID. Each session thus continues the earlier thread in a
 * `CODEX_HOME` of its own. Codex appends the lines of the turn to the copy. Returns the name of the copy with the original file.
 */
export async function writeHistory(codexHome: string, { id, file }: ResumableHistory) {
	const now = Temporal.Now.plainDateTimeISO();
	const day = join(
		codexHome,
		'sessions',
		String(now.year),
		String(now.month).padStart(2, '0'),
		String(now.day).padStart(2, '0'),
	);
	const stamp = now.toString({ smallestUnit: 'second' }).replaceAll(':', '-');
	const rollout = { name: `rollout-${stamp}-${id}.jsonl`, file } satisfies Rollout;
	await mkdir(day, { recursive: true });
	await copyFile(file, join(day, rollout.name), constants.COPYFILE_FICLONE);
	return rollout;
}
