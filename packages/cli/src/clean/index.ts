import { stdout } from 'node:process';

import {
	clean,
	CLEANUPS,
	measure,
	type CleanOptions,
	type SuiteSource,
} from '@ascendo/runner/clean/inlined';
import { format } from '@std/fmt/bytes';

import { paint } from '#style.ts';

import { CONSEQUENCES } from './consequences.ts';
import { cleanupLines } from './lines.ts';

export async function cleanSuite(options: CleanOptions) {
	const { sessions, bytes } = await clean(options);
	const { title } = CONSEQUENCES[options.kind];
	const count = sessions > 0 ? paint('dim', ` (${sessions} Sessions)`) : '';
	stdout.write(
		bytes === 0
			? `${paint('dim', `Nothing to Delete: ${title}`)}\n`
			: `${paint('green', 'Deleted')} ${title}${count}\n${paint('green', 'Freed')} ${paint('bold', format(bytes))}\n`,
	);
}

/** Shows what each cleanup would free and what it costs. It deletes nothing. */
export async function showCleanups(source: SuiteSource) {
	const lines = cleanupLines(await measure(source), paint, CLEANUPS);
	stdout.write(`${lines.join('\n')}\n`);
}
