#!/usr/bin/env node
import { resolve } from 'node:path';
import process, { cwd, stdout } from 'node:process';

import { clean, runSuite, sync, type RunResult } from '@ascendo/core';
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

const runCommand = command({
	name: 'run',
	desc: 'Run each task of the suite against the plugin and grade each run.',
	options: {
		suite: string()
			.desc('Suite directory, relative to the current directory.')
			.default('evals'),
		plugin: string().desc('Plugin directory, relative to the current directory.').default('.'),
	},
	transform({ suite, plugin }) {
		const root = cwd();
		return { root, suite: resolve(root, suite), plugin: resolve(root, plugin) };
	},
	async handler(options) {
		const controller = new AbortController();
		using listener = new DisposableStack();

		process.once('SIGINT', abort);
		listener.defer(() => {
			process.off('SIGINT', abort);
		});
		function abort() {
			controller.abort();
		}

		const { directory, tasks } = await runSuite({
			...options,
			signal: controller.signal,
			onRun: printRun,
		});
		for (const { id, summary } of tasks) {
			const { runs, passes, mean, passAtK, passHatK } = summary;
			stdout.write(`${id}: mean ${mean.toFixed(2)}, ${passes}/${runs} passed\n`);
			stdout.write(`  pass@1..${runs}: ${formatSeries(passAtK)}\n`);
			stdout.write(`  pass^1..${runs}: ${formatSeries(passHatK)}\n`);
		}
		stdout.write(`Results are in ${directory}.\n`);
	},
});

const cleanCommand = command({
	name: 'clean',
	desc: 'Delete the results of every run in .ascendo/runs.',
	async handler() {
		const directory = await clean(cwd());
		stdout.write(`Deleted ${directory}.\n`);
	},
});

await run([syncCommand, runCommand, cleanCommand], { name: 'asc' });

function printRun({ task, attempt, score, passed, graders, session }: RunResult) {
	const verdict = passed ? 'passed' : 'failed';
	stdout.write(`${task} #${attempt}: ${score.toFixed(2)} ${verdict}\n`);
	for (const error of session.errors) stdout.write(`  session error: ${error}\n`);
	for (const outcome of graders) stdout.write(`  ${describeOutcome(outcome)}\n`);
}

function describeOutcome({ id, score, rationale }: RunResult['graders'][number]) {
	const head = `${id}: ${score.toFixed(2)}`;
	return typeof rationale === 'undefined' ? head : `${head} (${rationale})`;
}

function formatSeries(values: readonly number[]) {
	return values.map(value => value.toFixed(2)).join(' ');
}
