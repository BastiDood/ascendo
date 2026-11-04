#!/usr/bin/env node
import { resolve } from 'node:path';
import { cwd, stdout } from 'node:process';

import { sync } from '@ascendo/core';
import { command, run, string } from '@drizzle-team/brocli';

const syncCommand = command({
	name: 'sync',
	desc: 'Generate the server types in .ascendo/types/servers.d.ts.',
	options: {
		suite: string()
			.desc('Suite directory, relative to the current directory.')
			.default('evals'),
	},
	transform({ suite }) {
		const root = cwd();
		return { root, suite: resolve(root, suite) };
	},
	async handler(options) {
		const { output, servers, tools } = await sync(options);
		stdout.write(`Wrote ${output} (${servers} servers, ${tools} tools).\n`);
	},
});

await run([syncCommand], { name: 'ascendo' });
