#!/usr/bin/env -S node --experimental-import-text
import { resolve } from 'node:path';
import process, { cwd, env, stderr, stdout } from 'node:process';
import { styleText } from 'node:util';

import { formatError } from '@ascendo/core';
import { PARTS, partLabel, shortReportId } from '@ascendo/reporter';
import { progressLine, reportLines, type Paint } from '@ascendo/reporter-ansi';
import { clean } from '@ascendo/runner/clean/inlined';
import { listCases } from '@ascendo/runner/list/inlined';
import { listPins, pinReport, selectPin, pinConflictText } from '@ascendo/runner/pin';
import { REFRESH_SCOPES, runSuite, type Mode, type RunOptions } from '@ascendo/runner/run/inlined';
import { sync } from '@ascendo/runner/sync';
import { Command, Option } from 'commander';

import { runGate } from './gate.ts';
import { importHtmlReporter } from './html.ts';
import { waveNotice } from './progress.ts';
import { sizeText } from './size.ts';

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

const asc = new Command('asc').enablePositionalOptions().addOption(SUITE).addOption(MARKETPLACE);

asc.command('list')
	.description('List pending cases. Print one case ID per line.')
	.argument('[globs...]', 'Select cases by ID or group.')
	.action(async globs => {
		const source = suiteSource();
		for (const id of await listCases({ ...source, globs })) stdout.write(`${id}\n`);
	});

asc.command('sync')
	.description('Generate the server types in .ascendo/local/types/servers.d.ts.')
	.action(async () => {
		if (asc.getOptionValueSource('marketplace') === 'cli') {
			asc.error('--marketplace does not apply to sync.');
		}

		const { suite } = asc.opts();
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
			'Run the first wave of full: each case with and without the plugin, 3 times each. Give a verdict for each role, and compare both conditions with the pin. A later full reuses these runs and adds only its second wave. Exit with 2 when the plugin regressed against the pin, and with 5 when a pinned case changed together with a plugin that it loads.',
		),
	)
	.addCommand(
		modeCommand(
			'full',
			'Run each case with and without the plugin in waves until each role has a verdict of enough power, give a verdict for each role, and compare both conditions with the pin. Only a full report can be pinned. Exit with 2 when the plugin regressed against the pin, and with 5 when a pinned case changed together with a plugin that it loads.',
		),
	);

function modeCommand(mode: Mode, description: string) {
	return new Command(mode)
		.description(description)
		.argument(
			'[globs...]',
			'Run only the cases whose ID or group matches a glob, such as tracker or "*/search".',
		)
		.addOption(
			new Option(
				'--refresh <scope>',
				'Replace stored runs and their recordings for the selected cases in this scope.',
			).choices(REFRESH_SCOPES),
		)
		.action(async (globs, { refresh }) => {
			const source = suiteSource();
			using interrupt = new Interrupt();

			// A broken install of the reporter fails before the suite runs.
			const html = await importHtmlReporter();

			let previousTotal = 0;

			const runOptions = {
				...source,
				mode,
				globs,
				env,
				signal: interrupt.signal,
				onEvent(event) {
					if (event.type === 'conflict') {
						stderr.write(`${pinConflictText(event.conflict)}\n\n`);
						return;
					}

					const { run: record, progress } = event;
					const notice = waveNotice(previousTotal, progress.total);
					previousTotal = progress.total;

					if (typeof notice !== 'undefined') {
						stderr.write(`${styleText('yellow', notice, { stream: stderr })}\n`);
					}

					stdout.write(`${progressLine(record, progress, paint)}\n`);
				},
				async present(reports, directory) {
					for (const { harness, file, report } of reports) {
						stdout.write(
							`\n${paint('bold', `\`${harness}\``)}\n\n${reportLines(report, paint).join('\n')}\n`,
						);
						stdout.write(
							`Report ${paint('bold', `\`${shortReportId(report.id)}\``)} of \`${harness}\`: \`${file}\`\n`,
						);
					}

					if (typeof html !== 'undefined') {
						for (const { harness, page } of await html.writeHtmlReports(
							directory,
							reports,
						)) {
							stdout.write(`HTML report of \`${harness}\`: \`${page}\`\n`);
						}
					}
				},
			} satisfies RunOptions;

			try {
				const { outcome } = await runSuite(
					typeof refresh === 'undefined' ? runOptions : { ...runOptions, refresh },
				);
				const { code, messages } = runGate(outcome);
				for (const message of messages) stderr.write(`${message}\n`);
				process.exitCode = code;
			} catch (error) {
				if (
					interrupt.signal.aborted &&
					Error.isError(error) &&
					error.name === 'AbortError'
				) {
					process.exitCode = 130;
					return;
				}
				throw error;
			}
		});
}

const pin = asc
	.command('pin')
	.hook('preAction', () => {
		for (const name of ['suite', 'marketplace']) {
			if (asc.getOptionValueSource(name) === 'cli') {
				asc.error(`--${name} does not apply to pin.`);
			}
		}
	})
	.description('Retain and select a complete full report of the whole suite for one Harness.')
	.argument('<harness>', 'Harness ID.')
	.argument('<id>', 'Report ID or unique prefix.')
	.action(pinAction(pinReport));

pin.command('add')
	.description('Retain and select a report even when the Harness ID is a pin command.')
	.argument('<harness>', 'Harness ID.')
	.argument('<id>', 'Report ID or unique prefix.')
	.action(pinAction(pinReport));

pin.command('select')
	.description('Restore a retained Pin without reading local reports or running the suite.')
	.argument('<harness>', 'Harness ID.')
	.argument('<id>', 'Retained report ID or unique prefix.')
	.action(pinAction(selectPin));

function pinAction(operation: typeof pinReport) {
	return async (harness: string, prefix: string) => {
		const { file, pin: selected, versions } = await operation({ root: cwd(), harness, prefix });

		stdout.write(
			`Selected report ${shortReportId(selected.report)} (${selected.startedAt}) of ${harness} at ${file}.\n`,
		);

		for (const part of PARTS) {
			if (versions[part].length > 1) {
				stderr.write(
					`The pin of ${harness} mixes ${partLabel(part)} of the harness versions ${versions[part].join(', ')}.\n`,
				);
			}
		}
	};
}

pin.command('list')
	.description('List retained Pins by evaluation time and mark the current Pin.')
	.argument('<harness>', 'Harness ID.')
	.action(async (harness: string) => {
		const entries = await listPins(cwd(), harness);
		if (entries.length === 0) stdout.write(`No Pins for ${harness}.\n`);
		for (const { report, startedAt, current } of entries) {
			stdout.write(`${startedAt}  ${report}${current ? '  (current)' : ''}\n`);
		}
	});

asc.command('clean')
	.description(
		'Delete the reports, their HTML pages, the raw session logs, the leftovers of interrupted writes, and the stored sessions that the current suite no longer uses. The pins stay.',
	)
	.option(
		'--aggressive',
		'Keep only the stored sessions that the next run reuses and the plans of a full run of the whole suite. A revert of a plugin then runs its sessions again.',
		false,
	)
	.action(async ({ aggressive }) => {
		const source = suiteSource();

		const { sessions, bytes, directories } = await clean({
			...source,
			aggressive,
		});

		if (sessions > 0) {
			stdout.write(`Deleted ${sessions.toString()} sessions (${sizeText(bytes)}).\n`);
		}
		for (const directory of directories) {
			stdout.write(`Deleted ${directory}.\n`);
		}
	});

function suiteSource() {
	const root = cwd();
	const { suite, marketplace } = asc.opts();
	return { root, suite: resolve(root, suite), source: resolve(root, marketplace) };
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
