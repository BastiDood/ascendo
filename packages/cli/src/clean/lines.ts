import type { Paint } from '@ascendo/reporter-ansi';
import type { Cleanup, Measured } from '@ascendo/runner/clean/inlined';
import { format } from '@std/fmt/bytes';

import { CONSEQUENCES, type Risk } from './consequences.ts';

const COMMAND_WIDTH = 23;
const SIZE_WIDTH = 7;
const INDENT = ' '.repeat(COMMAND_WIDTH + SIZE_WIDTH + 4);

/** The cleanups in the given order. One that would free nothing recedes as a whole. */
export function cleanupLines(kinds: readonly Cleanup[], measured: Measured, paint: Paint) {
	const lines = [
		`${paint('bold', 'Disk Space')}  ${paint('dim', 'Nothing was deleted. The cleanups go from safe to costly.')}`,
	];
	for (const kind of kinds) {
		const { title, risk, loss } = CONSEQUENCES[kind];
		const { bytes } = measured[kind];
		const command = `asc clean ${kind}`.padEnd(COMMAND_WIDTH);
		if (bytes === 0) {
			const size = 'Empty'.padStart(SIZE_WIDTH);
			lines.push('', paint('dim', `  ${command}${size}  ${title}`));
			continue;
		}

		const size = format(bytes).padStart(SIZE_WIDTH);
		lines.push(
			'',
			`  ${paint('cyan', command)}${paint('bold', size)}  ${paint('bold', title)}`,
			`${INDENT}${riskText(risk, paint)}  ${paint('dim', loss)}`,
		);
	}
	lines.push(
		'',
		paint(
			'dim',
			'The pins always stay. If your team shares the cache, it loses the same files.',
		),
	);
	return lines;
}

function riskText(risk: Risk, paint: Paint) {
	switch (risk) {
		case 'none':
			return paint('green', 'Safe');
		case 'other-branches':
			return paint('yellow', 'Usually Safe');
		case 'reverts':
			return paint('yellow', 'Safe If You Keep Your Edits');
		case 'grader-edits':
			return paint('red', 'Costly to Undo');
	}
}
