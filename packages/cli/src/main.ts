#!/usr/bin/env node
import { resolve } from 'node:path';
import process, { cwd, env, stderr, stdout } from 'node:process';

import {
	clean,
	credentialsFrom,
	formatError,
	pinReport,
	runSuite,
	shortReportId,
	sync,
	type Mode,
	type Report,
} from '@ascendo/core';
import { boolean, command, positional, run, string, type BroCliEvent } from '@drizzle-team/brocli';

import { regressionOf } from './gate.ts';
import { progressLine, reportLines } from './output.ts';

// The exit code of a process that SIGINT ends.
const INTERRUPTED = 130;

// The exit code of an invocation whose plugin arm regressed against the pin.
const REGRESSED = 2;

const syncCommand = command({
	name: 'sync',
	desc: 'Generate the server types in .ascendo/local/types/servers.d.ts.',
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
	subcommands: [
		modeCommand(
			'lite',
			'Run each case with the plugin, and compare it with the pin. Exit with 2 when the plugin regressed against the pin.',
		),
		modeCommand(
			'full',
			'Run each case with and without the plugin, give a verdict for each role, and compare both arms with the pin. Exit with 2 when the plugin regressed against the pin.',
		),
	],
});

function modeCommand(mode: Mode, desc: string) {
	return command({
		name: mode,
		desc,
		options: {
			suite: string()
				.desc('Suite directory, relative to the current directory.')
				.default('evals'),
			marketplace: string()
				.desc(
					'Directory with .claude-plugin/marketplace.json, or one plugin, relative to the current directory.',
				)
				.default('.'),
			force: boolean()
				.desc('Run every session again instead of reusing earlier runs.')
				.default(false),
		},
		transform({ suite, marketplace, force }) {
			const root = cwd();
			return {
				root,
				suite: resolve(root, suite),
				source: resolve(root, marketplace),
				mode,
				force,
			};
		},
		async handler(options) {
			const credentials = credentialsFrom(env);
			using interrupt = new Interrupt();

			const { file, report } = await runSuite({
				...options,
				credentials,
				signal: interrupt.signal,
				onRun(record, progress) {
					stdout.write(`${progressLine(record, progress)}\n`);
				},
			});
			stdout.write(`\n${reportLines(report).join('\n')}\n`);
			stdout.write(`Report ${shortReportId(report.id)} is in ${file}.\n`);
			reportStop(report);
			reportRegression(report);
		},
	});
}

const pinCommand = command({
	name: 'pin',
	desc: 'Pin a complete full report as the reference that later runs compare with: the newest one, or the one whose ID starts with the given prefix.',
	options: {
		id: positional('id').desc('Report ID or a unique prefix of it, as asc run prints it.'),
	},
	async handler({ id }) {
		const { file, pin } = await pinReport(cwd(), id);
		stdout.write(`Pinned report ${shortReportId(pin.report)} (${pin.startedAt}) to ${file}.\n`);
	},
});

const cleanCommand = command({
	name: 'clean',
	desc: 'Delete the reports in .ascendo/local/reports/.',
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

await run([syncCommand, runCommand, pinCommand, cleanCommand], { name: 'asc', theme: printError });

/** Brocli calls this for every event; it handles only the errors that a command throws. */
function printError(event: BroCliEvent) {
	if (event.type === 'error' && event.violation === 'unknown_error') {
		stderr.write(`${formatError(event.error)}\n`);
		return true;
	}
	return false;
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

function reportRegression(report: Report) {
	const message = regressionOf(report);
	if (typeof message === 'undefined') return;

	stderr.write(`${message}\n`);
	process.exitCode = REGRESSED;
}
