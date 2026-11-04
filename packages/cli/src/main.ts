#!/usr/bin/env node
import { resolve } from 'node:path';
import process, { cwd, stdout, stderr } from 'node:process';
import { parseArgs } from 'node:util';

import { sync } from '@ascendo/core';

const {
	positionals: [command],
	values,
} = parseArgs({
	allowPositionals: true,
	options: { suite: { type: 'string', default: 'evals' } },
});

if (command === 'sync') {
	const root = cwd();
	const { output, servers, tools } = await sync({ root, suite: resolve(root, values.suite) });
	stdout.write(`Wrote ${output} (${servers} servers, ${tools} tools).\n`);
} else {
	const placeholder = command ?? '(none)';
	stderr.write(`ascendo: unknown command ${placeholder}\n`);
	process.exitCode = 1;
}
