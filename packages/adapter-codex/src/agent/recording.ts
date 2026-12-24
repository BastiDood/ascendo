import { constants, copyFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';

import { AscendoError } from '@ascendo/core';
import type { ResumableHistory } from '@ascendo/core/harness';

import type { Rollout } from './rollouts.ts';

/** A completed turn always leaves its rollout. A missing one therefore means that Codex changed where it keeps them. */
export class MissingRolloutError extends AscendoError {
	override readonly name = 'MissingRolloutError';

	constructor(thread: string) {
		super(`Codex stored no rollout of the thread \`${thread}\`.`);
	}
}

export function recordingOf(id: string, rollouts: Iterable<Rollout>) {
	// Codex finds the rollout of a thread by the thread ID at the end of its name.
	const rollout = Iterator.from(rollouts).find(({ name }) => name.endsWith(`-${id}.jsonl`));
	if (typeof rollout === 'undefined') throw new MissingRolloutError(id);

	return { id, file: rollout.file } satisfies ResumableHistory;
}

/**
 * Codex keys the prompt cache by the thread ID. Each session thus continues the recorded thread in a
 * `CODEX_HOME` of its own. Codex appends the lines of the turn to the copy. Returns the name of the copy with the recorded file.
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
