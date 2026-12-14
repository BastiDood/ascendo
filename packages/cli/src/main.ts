#!/usr/bin/env -S node --experimental-import-text
import { resolve } from 'node:path';
import process, { cwd, env, stderr, stdout } from 'node:process';
import { styleText } from 'node:util';

import {
	clean,
	formatError,
	ownCheckout,
	PARTS,
	partLabel,
	pinConflictText,
	pinReport,
	REFRESH_SCOPES,
	runSuite,
	shareCheckout,
	shortReportId,
	sync,
	type Mode,
	type PinConflict,
	type Report,
	type RunOptions,
} from '@ascendo/core';
import { progressLine, reportLines, type Paint } from '@ascendo/reporter-ansi';
import { Command, Option } from 'commander';

import { regressionOf } from './gate.ts';
import { cleanHtmlReports, importHtmlReporter, writeHtmlReports } from './html.ts';
import { waveNotice } from './progress.ts';
import { sizeText } from './size.ts';

// The exit code of a process that SIGINT ends.
const INTERRUPTED = 130;

// The exit code of an invocation whose cases and plugins both changed since the pin.
const CONFLICTED = 1;

// The exit code of an invocation whose plugin condition regressed against the pin.
const REGRESSED = 2;

// `styleText` checks the stream. Piped output and `NO_COLOR` therefore get plain text.
const paint = ((format, text) => styleText(format, text, { stream: stdout })) satisfies Paint;

const SUITE = new Option(
	'--suite <directory>',
	'Suite directory, relative to the current directory.',
).default('evals');

const MARKETPLACE = new Option(
	'--marketplace <directory>',
	'Directory with .claude-plugin/marketplace.json, or one plugin, relative to the current directory.',
).default('.');

const asc = new Command('asc');

asc.command('sync')
	.description('Generate the server types in .ascendo/local/types/servers.d.ts.')
	.addOption(SUITE)
	.action(async ({ suite }) => {
		const root = cwd();
		const { output, servers, tools } = await sync({ root, suite: resolve(root, suite) });
		stdout.write(`Wrote ${output} (${servers} servers, ${tools} tools).\n`);
	});

asc.command('run')
	.description(
		'Run the cases of the suite against the plugin, reusing every unchanged run of earlier invocations.',
	)
	.addCommand(
		modeCommand(
			'lite',
			'Run the first wave of full: each case with and without the plugin, 3 times each. Give a verdict for each role, and compare both conditions with the pin. A later full reuses these runs and adds only its second wave. Exit with 2 when the plugin regressed against the pin, and with 1 when a pinned case changed together with a plugin that it loads.',
		),
	)
	.addCommand(
		modeCommand(
			'full',
			'Run each case with and without the plugin in waves until each role has a verdict of enough power, give a verdict for each role, and compare both conditions with the pin. Only a full report can be pinned. Exit with 2 when the plugin regressed against the pin, and with 1 when a pinned case changed together with a plugin that it loads.',
		),
	);

asc.command('pin')
	.description(
		'Pin a complete full report of the whole suite as the reference that later runs compare with: the newest one, or the one whose ID starts with the given prefix.',
	)
	.argument('[id]', 'Report ID or a unique prefix of it, as asc run prints it.')
	.action(async id => {
		for (const { harness, file, pin, versions } of await pinReport(cwd(), id)) {
			stdout.write(
				`Pinned report ${shortReportId(pin.report)} (${pin.startedAt}) of ${harness} to ${file}.\n`,
			);
			for (const part of PARTS) {
				if (versions[part].length > 1) {
					stderr.write(
						`The pin of ${harness} mixes ${partLabel(part)} of the harness versions ${versions[part].join(', ')}.\n`,
					);
				}
			}
		}
	});

asc.command('clean')
	.description(
		'Delete the reports, their HTML pages, the raw session logs, the leftovers of interrupted writes, and the stored sessions that the current suite no longer uses. The pins stay.',
	)
	.addOption(SUITE)
	.addOption(MARKETPLACE)
	.option(
		'--aggressive',
		'Keep only the stored sessions that the next run reuses and the plans of a full run of the whole suite. A revert of a plugin then runs its sessions again.',
		false,
	)
	.action(async ({ suite, marketplace, aggressive }) => {
		const root = cwd();
		using _ = await ownCheckout(root);
		const { sessions, bytes, directories } = await clean({
			root,
			suite: resolve(root, suite),
			source: resolve(root, marketplace),
			aggressive,
		});
		directories.push(await cleanHtmlReports(root));
		if (sessions > 0) {
			stdout.write(`Deleted ${sessions.toString()} sessions (${sizeText(bytes)}).\n`);
		}
		for (const directory of directories) {
			stdout.write(`Deleted ${directory}.\n`);
		}
	});

function modeCommand(mode: Mode, description: string) {
	return new Command(mode)
		.description(description)
		.argument(
			'[globs...]',
			'Run only the cases whose ID or group matches a glob, such as tracker or "*/search".',
		)
		.addOption(SUITE)
		.addOption(MARKETPLACE)
		.addOption(
			new Option(
				'--refresh <scope>',
				'Replace stored runs and their recordings for the selected cases in this scope.',
			).choices(REFRESH_SCOPES),
		)
		.action(async (globs, { suite, marketplace, refresh }) => {
			const root = cwd();
			// Ctrl+C ends a process that waits here as usual. It holds nothing yet.
			using _ = await shareCheckout(root);
			using interrupt = new Interrupt();

			// A broken install of the reporter fails before the suite runs.
			const html = await importHtmlReporter();

			const conflicts: PinConflict[] = [];
			let previousTotal = 0;

			const runOptions = {
				root,
				suite: resolve(root, suite),
				source: resolve(root, marketplace),
				mode,
				globs,
				env,
				signal: interrupt.signal,
				onRun(record, progress) {
					const notice = waveNotice(previousTotal, progress.total);
					previousTotal = progress.total;

					if (typeof notice !== 'undefined') {
						stderr.write(`${styleText('yellow', notice, { stream: stderr })}\n`);
					}

					stdout.write(`${progressLine(record, progress, paint)}\n`);
				},
				onPinConflict(conflict) {
					conflicts.push(conflict);
					stderr.write(`${pinConflictText(conflict)}\n\n`);
				},
			} satisfies RunOptions;
			const reports = await runSuite(
				typeof refresh === 'undefined' ? runOptions : { ...runOptions, refresh },
			);

			for (const { harness, file, report } of reports) {
				stdout.write(
					`\n${paint('bold', `\`${harness}\``)}\n\n${reportLines(report, paint).join('\n')}\n`,
				);
				stdout.write(
					`Report ${paint('bold', `\`${shortReportId(report.id)}\``)} of \`${harness}\`: \`${file}\`\n`,
				);
			}

			if (typeof html !== 'undefined') {
				for (const { harness, page } of await writeHtmlReports(html, root, reports)) {
					stdout.write(`HTML report of \`${harness}\`: \`${page}\`\n`);
				}
			}

			// A stop keeps its own exit code, so that a regression decides only a complete invocation.
			reportStops(reports.map(({ report }) => report));

			if (typeof process.exitCode === 'undefined') {
				for (const { report } of reports) reportRegression(report);
			}
			if (conflicts.length > 0) process.exitCode ??= CONFLICTED;
		});
}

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

try {
	await asc.parseAsync();
} catch (error) {
	asc.error(formatError(error));
}

/**
 * A stopped invocation still wrote its reports; the exit code says that they are incomplete. An
 * interrupt and a failure stop every harness. Each message therefore prints once. A rate limit
 * stops only the harness that it names.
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
			return `Stopped \`${harness}\` at the usage limit${resets}. Run again to finish the suite.`;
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
