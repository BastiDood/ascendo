import { stdout } from 'node:process';

import { clean, type CleanOptions } from '@ascendo/runner/clean/inlined';

import { sizeText } from './size.ts';

export async function cleanSuite(options: CleanOptions) {
	const { sessions, bytes, directories } = await clean(options);
	if (sessions > 0) {
		stdout.write(`Deleted ${sessions.toString()} sessions (${sizeText(bytes)}).\n`);
	}
	for (const directory of directories) {
		stdout.write(`Deleted \`${directory}\`.\n`);
	}
}
