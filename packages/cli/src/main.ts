#!/usr/bin/env node
import { resolve } from 'node:path';
import process, { cwd, env, stderr, stdout } from 'node:process';
import { styleText } from 'node:util';

import {
	clean,
	formatError,
	pinReport,
	runSuite,
	shortReportId,
	sync,
	type Mode,
	type Report,
} from '@ascendo/core';
import { progressLine, reportLines, type Paint } from '@ascendo/reporter-ansi';
import { boolean, command, positional, run, string, type BroCliEvent } from '@drizzle-team/brocli';

import { regressionOf } from './gate.ts';
import { importHtmlReporter, writeHtmlReports } from './html.ts';

// The exit code of a process that SIGINT ends.
const INTERRUPTED = 130;

// The exit code of an invocation whose plugin condition regressed against the pin.
const REGRESSED = 2;

// `styleText` checks the stream, so piped output and `NO_COLOR` get plain text.
const paint = ((format, text) => styleText(format, text, { stream: stdout })) satisfies Paint;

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
			'Run each case with and without the plugin, give a verdict for each role, and compare both conditions with the pin. Exit with 2 when the plugin regressed against the pin.',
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
			using interrupt = new Interrupt();

			// A broken install of the reporter fails before the suite runs.
			const html = await importHtmlReporter();
			const reports = await runSuite({
				...options,
				env,
				signal: interrupt.signal,
				onRun(record, progress) {
					stdout.write(`${progressLine(record, progress, paint)}\n`);
				},
			});
			for (const { harness, file, report } of reports) {
				stdout.write(
					`\n${paint('bold', harness)}\n\n${reportLines(report, paint).join('\n')}\n`,
				);
				stdout.write(
					`Report ${paint('bold', shortReportId(report.id))} of ${harness}: ${file}\n`,
				);
			}
			if (typeof html !== 'undefined') {
				for (const { harness, page } of await writeHtmlReports(html, reports)) {
					stdout.write(`HTML report of ${harness}: ${page}\n`);
				}
			}
			// A stop keeps its own exit code, so that a regression decides only a complete invocation.
			reportStops(reports.map(({ report }) => report));
			if (typeof process.exitCode === 'undefined') {
				for (const { report } of reports) reportRegression(report);
			}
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
		for (const { harness, file, pin } of await pinReport(cwd(), id)) {
			stdout.write(
				`Pinned report ${shortReportId(pin.report)} (${pin.startedAt}) of ${harness} to ${file}.\n`,
			);
		}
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

/**
 * A stopped invocation still wrote its reports; the exit code says that they are incomplete. An
 * interrupt and a failure stop every harness, so each message prints once. A rate limit stops only
 * the harness that it names.
 */
function reportStops(reports: readonly Report[]) {
	const messages = new Set<string>();
	for (const { stopped, settings } of reports) {
		if (typeof stopped === 'undefined') continue;

		messages.add(stopMessage(stopped, settings.run.harness));
		if (stopped.reason === 'interrupt') process.exitCode = INTERRUPTED;
		else process.exitCode ??= 1;
	}
	for (const message of messages) stderr.write(`${message}\n`);
}

function stopMessage(stopped: NonNullable<Report['stopped']>, harness: string) {
	switch (stopped.reason) {
		case 'interrupt':
			return 'Aborted.';
		case 'rate_limit': {
			const resets =
				typeof stopped.resetsAt === 'undefined' ? '' : `; it resets at ${stopped.resetsAt}`;
			return `Stopped ${harness} at the usage limit${resets}. Run again to finish the suite.`;
		}
		case 'error':
			return stopped.message;
	}
}

function reportRegression(report: Report) {
	const message = regressionOf(report);
	if (typeof message === 'undefined') return;

	stderr.write(`${message}\n`);
	process.exitCode = REGRESSED;
}
