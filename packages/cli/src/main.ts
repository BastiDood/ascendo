#!/usr/bin/env node
import { resolve } from 'node:path';
import process, { cwd, env, stderr, stdout } from 'node:process';

import {
	severityOf,
	clean,
	credentialsFrom,
	formatError,
	runSuite,
	sync,
	type ArmSummary,
	type Report,
	type RunRecord,
	type CaseSummary,
} from '@ascendo/core';
import { boolean, command, run, string, type BroCliEvent } from '@drizzle-team/brocli';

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
	desc: 'Run each case of the suite against the plugin, reusing every unchanged run of earlier invocations.',
	options: {
		suite: string()
			.desc('Suite directory, relative to the current directory.')
			.default('evals'),
		plugin: string().desc('Plugin directory, relative to the current directory.').default('.'),
		force: boolean()
			.desc('Run every session again instead of reusing earlier runs.')
			.default(false),
	},
	transform({ suite, plugin, force }) {
		const root = cwd();
		return { root, suite: resolve(root, suite), plugin: resolve(root, plugin), force };
	},
	async handler(options) {
		const credentials = credentialsFrom(env);
		using interrupt = new Interrupt();

		const { file, report } = await runSuite({
			...options,
			credentials,
			signal: interrupt.signal,
			onRun: printRun,
		});
		printReport(report);
		stdout.write(`The report is in ${file}.\n`);
		reportStop(report);
	},
});

const cleanCommand = command({
	name: 'clean',
	desc: 'Delete the reports in .ascendo/reports/.',
	async handler() {
		const directory = await clean(cwd());
		stdout.write(`Deleted ${directory}.\n`);
	},
});

/** Ctrl+C aborts the invocation until disposal, so that a later Ctrl+C ends the process as usual. */
class Interrupt implements Disposable {
	readonly #controller = new AbortController();
	readonly #abort = () => {
		this.#controller.abort();
	};

	constructor() {
		process.once('SIGINT', this.#abort);
	}

	get signal() {
		return this.#controller.signal;
	}

	[Symbol.dispose]() {
		process.off('SIGINT', this.#abort);
	}
}

await run([syncCommand, runCommand, cleanCommand], { name: 'asc', theme: printError });

/** Brocli calls this for every event; it handles only the errors that a command throws. */
function printError(event: BroCliEvent) {
	if (event.type === 'error' && event.violation === 'unknown_error') {
		stderr.write(`${formatError(event.error)}\n`);
		return true;
	}
	return false;
}

function printRun(record: RunRecord) {
	const label = `${record.case} ${record.arm} #${record.attempt}`;
	if (record.status === 'interrupted') {
		stdout.write(`${label}: interrupted\n`);
		return;
	}

	const verdict = record.passed ? 'passed' : 'failed';
	const reused = record.reused === 'none' ? '' : ` (reused ${record.reused})`;
	const usable = record.usable ? '' : ', not usable';
	stdout.write(`${label}: ${record.score.toFixed(2)} ${verdict}${usable}${reused}\n`);

	for (const error of record.session.errors) stdout.write(`  session error: ${error}\n`);
	if (record.triggers.length > 0) stdout.write(`  triggered: ${record.triggers.join(', ')}\n`);
	for (const { id, score, rationale } of record.graders) {
		const head = `${id}: ${score.toFixed(2)}`;
		stdout.write(`  ${typeof rationale === 'undefined' ? head : `${head} (${rationale})`}\n`);
	}
}

function printReport({ cases, summary, ablation, cost }: Report) {
	const ordered = cases.toSorted(compareCases);
	for (const evalCase of ordered) {
		const label =
			typeof evalCase.ablation === 'undefined'
				? evalCase.id
				: `${evalCase.id} [${evalCase.ablation.class}]`;
		printArm(label, evalCase.plugin.summary);

		const { runs, expected, unexpected } = evalCase.triggers;
		for (const { name, fired } of expected) {
			stdout.write(`  expected ${name}: ${fired}/${runs}\n`);
		}
		for (const { name, fired } of unexpected) {
			stdout.write(`  unexpected ${name}: ${fired}/${runs}\n`);
		}

		if (typeof evalCase.ablation !== 'undefined') {
			printArm(`${evalCase.id} baseline`, evalCase.ablation.baseline.summary);
		}
	}

	const { agentUsd, judgeUsd, recordingUsd } = cost;
	const costs = `$${agentUsd.toFixed(4)} agent, $${judgeUsd.toFixed(4)} judges, $${recordingUsd.toFixed(4)} recordings`;
	stdout.write(`suite: ${meanOf(summary)} over ${summary.cases} cases, ${costs}\n`);
	printRates(summary);
	printExcluded('suite', summary.excluded);

	if (typeof ablation !== 'undefined') {
		printExcluded('baseline', ablation.baseline.excluded);

		const counts = Object.entries(ablation.classes).filter(([, count]) => count > 0);
		stdout.write(`classes: ${counts.map(([name, count]) => `${count} ${name}`).join(', ')}\n`);
	}
}

/** The most severe class first; a suite without a baseline has no classes and keeps its order. */
function compareCases({ ablation: a }: CaseSummary, { ablation: b }: CaseSummary) {
	return typeof a === 'undefined' || typeof b === 'undefined'
		? 0
		: severityOf(a.class) - severityOf(b.class);
}

function printArm(label: string, { runs, finished, passes, ...rates }: ArmSummary) {
	const counted = runs === finished ? `${runs}` : `${runs} of ${finished} usable`;
	stdout.write(`${label}: ${meanOf(rates)}, ${passes}/${counted} passed\n`);
	printRates(rates);
}

/** A summary without a usable run has no mean, so that no 0 stands for runs that never counted. */
function meanOf({ mean }: Pick<ArmSummary, 'mean'>) {
	return typeof mean === 'undefined' ? 'no usable run' : `mean ${mean.toFixed(2)}`;
}

function printExcluded(label: string, excluded: readonly string[]) {
	if (excluded.length === 0) return;
	stdout.write(`  ${label} leaves out ${excluded.join(', ')}: no usable run\n`);
}

function printRates({ passAtK, passHatK }: Pick<ArmSummary, 'passAtK' | 'passHatK'>) {
	stdout.write(`  pass@1..${passAtK.length}: ${formatSeries(passAtK)}\n`);
	stdout.write(`  pass^1..${passHatK.length}: ${formatSeries(passHatK)}\n`);
}

function formatSeries(values: readonly number[]) {
	return values.map(value => value.toFixed(2)).join(' ');
}

/** A stopped invocation still wrote its report; the exit code says that it is incomplete. */
function reportStop(report: Report) {
	const { stopped } = report;
	if (typeof stopped === 'undefined') return;

	switch (stopped.reason) {
		case 'interrupt':
			stderr.write('Aborted.\n');
			process.exitCode = INTERRUPTED;
			return;
		case 'rate_limit': {
			const resets =
				typeof stopped.resetsAt === 'undefined' ? '' : `; it resets at ${stopped.resetsAt}`;
			stderr.write(`Stopped at the usage limit${resets}. Run again to finish the suite.\n`);
			process.exitCode = 1;
			return;
		}
		case 'error':
			stderr.write(`${stopped.message}\n`);
			process.exitCode = 1;
	}
}
