#!/usr/bin/env node
import { resolve } from 'node:path';
import process, { cwd, stderr, stdout } from 'node:process';

import {
	clean,
	formatError,
	runSuite,
	sync,
	type Report,
	type RunOptions,
	type RunResult,
} from '@ascendo/core';
import { command, run, string, type BroCliEvent } from '@drizzle-team/brocli';

// The exit code of a process that SIGINT ends.
const INTERRUPTED = 130;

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

		const result = await runUntilInterrupt({
			...options,
			signal: controller.signal,
			onRun: printRun,
		});
		if (typeof result === 'undefined') {
			reportInterrupt();
			return;
		}

		const { directory, report } = result;
		printReport(report);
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

await run([syncCommand, runCommand, cleanCommand], { name: 'asc', theme: printError });

/** An abort surfaces as whatever error the interrupted step throws, which says nothing new. */
async function runUntilInterrupt(options: RunOptions) {
	try {
		return await runSuite(options);
	} catch (error) {
		if (options.signal.aborted) return;
		throw error;
	}
}

function reportInterrupt() {
	stderr.write('Aborted.\n');
	process.exitCode = INTERRUPTED;
}

/** Brocli calls this for every event; it handles only the errors that a command throws. */
function printError(event: BroCliEvent) {
	if (event.type === 'error' && event.violation === 'unknown_error') {
		stderr.write(`${formatError(event.error)}\n`);
		return true;
	}
	return false;
}

function printRun({ task, baseline, attempt, score, passed, graders, session }: RunResult) {
	const verdict = passed ? 'passed' : 'failed';
	const label = baseline ? `${task} baseline` : task;
	stdout.write(`${label} #${attempt}: ${score.toFixed(2)} ${verdict}\n`);
	for (const error of session.errors) stdout.write(`  session error: ${error}\n`);
	for (const outcome of graders) stdout.write(`  ${describeOutcome(outcome)}\n`);
}

function describeOutcome({ id, score, rationale }: RunResult['graders'][number]) {
	const head = `${id}: ${score.toFixed(2)}`;
	return typeof rationale === 'undefined' ? head : `${head} (${rationale})`;
}

function printReport({ tasks, summary, baseline, cost: { agentUsd, judgeUsd } }: Report) {
	for (const { id, summary: task, baseline: taskBaseline } of tasks) {
		printTask(id, task);
		if (typeof taskBaseline !== 'undefined') printTask(`${id} baseline`, taskBaseline.summary);
	}

	const costs = `$${agentUsd.toFixed(4)} agent, $${judgeUsd.toFixed(4)} judges`;
	stdout.write(`suite: mean ${summary.mean.toFixed(2)} over ${summary.tasks} tasks, ${costs}\n`);
	printRates(summary);
	if (typeof baseline !== 'undefined') {
		stdout.write(
			`suite baseline: mean ${baseline.mean.toFixed(2)} over ${baseline.tasks} tasks\n`,
		);
		printRates(baseline);
	}
}

function printTask(label: string, task: Report['tasks'][number]['summary']) {
	stdout.write(`${label}: mean ${task.mean.toFixed(2)}, ${task.passes}/${task.runs} passed\n`);
	printRates(task);
}

function printRates({ passAtK, passHatK }: Pick<Report['summary'], 'passAtK' | 'passHatK'>) {
	stdout.write(`  pass@1..${passAtK.length}: ${formatSeries(passAtK)}\n`);
	stdout.write(`  pass^1..${passHatK.length}: ${formatSeries(passHatK)}\n`);
}

function formatSeries(values: readonly number[]) {
	return values.map(value => value.toFixed(2)).join(' ');
}
