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

interface RunArguments extends Pick<RunOptions, 'root' | 'suite' | 'plugin'> {
	skills?: readonly string[];
}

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
		skills: string().desc(
			'Comma-separated skills to enable, as name or plugin:skill. An empty list enables none. Defaults to every skill.',
		),
	},
	transform({ suite, plugin, skills }) {
		const root = cwd();
		const options: RunArguments = {
			root,
			suite: resolve(root, suite),
			plugin: resolve(root, plugin),
		};
		if (typeof skills !== 'undefined') options.skills = parseSkills(skills);
		return options;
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

/** Brocli has no repeatable options; skill names cannot contain commas, so a comma separates them. */
function parseSkills(skills: string) {
	return skills
		.split(',')
		.map(name => name.trim())
		.filter(({ length }) => length > 0);
}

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

function printReport({ tasks, summary, cost: { agentUsd, judgeUsd } }: Report) {
	for (const { id, summary: task } of tasks) {
		stdout.write(`${id}: mean ${task.mean.toFixed(2)}, ${task.passes}/${task.runs} passed\n`);
		printRates(task);
	}

	const costs = `$${agentUsd.toFixed(4)} agent, $${judgeUsd.toFixed(4)} judges`;
	stdout.write(`suite: mean ${summary.mean.toFixed(2)} over ${summary.tasks} tasks, ${costs}\n`);
	printRates(summary);
}

function printRates({ passAtK, passHatK }: Pick<Report['summary'], 'passAtK' | 'passHatK'>) {
	stdout.write(`  pass@1..${passAtK.length}: ${formatSeries(passAtK)}\n`);
	stdout.write(`  pass^1..${passHatK.length}: ${formatSeries(passHatK)}\n`);
}

function formatSeries(values: readonly number[]) {
	return values.map(value => value.toFixed(2)).join(' ');
}
