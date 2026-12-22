import { stdout } from 'node:process';

import { clean, measure, CLEANUPS, type CleanOptions } from '@ascendo/runner/clean/inlined';

import { CONSEQUENCES } from './consequences.ts';
import { sizeText } from './size.ts';

export async function cleanSuite(options: CleanOptions) {
	const { sessions, bytes } = await clean(options);
	const { what } = CONSEQUENCES[options.kind];
	const count = sessions > 0 ? ` It removed ${sessions} sessions.` : '';
	stdout.write(
		bytes === 0
			? `Nothing to delete: ${what}.\n`
			: `Deleted ${what}. This freed ${sizeText(bytes)}.${count}\n`,
	);
}

/** Shows what each cleanup would free and what it costs. It deletes nothing. */
export async function showCleanups(source: Parameters<typeof measure>[0]) {
	const measured = await measure(source);
	const lines = CLEANUPS.map(kind => {
		const { what, loss } = CONSEQUENCES[kind];
		const command = `asc clean ${kind}`.padEnd(COMMAND_WIDTH);
		const { bytes } = measured[kind];
		return `${command}${(bytes === 0 ? 'nothing' : sizeText(bytes)).padStart(SIZE_WIDTH)}  ${what}\n${INDENT}${loss}`;
	});
	stdout.write(
		`Nothing was deleted. These commands free space, from safe to costly:\n\n${lines.join('\n\n')}\n\nThe pins always stay. If you share the cache through Git, your next commit deletes the same runs or transcripts for your team.\n`,
	);
}

const COMMAND_WIDTH = 24;
const SIZE_WIDTH = 9;
const INDENT = ' '.repeat(COMMAND_WIDTH + SIZE_WIDTH + 2);
