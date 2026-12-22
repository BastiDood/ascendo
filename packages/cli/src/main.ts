#!/usr/bin/env -S node --experimental-import-text
import { resolve } from 'node:path';
import process, { cwd, stdout } from 'node:process';
import { styleText } from 'node:util';

import type { Cleanup } from '@ascendo/runner/clean/inlined';
import type { Mode, REFRESH_SCOPES } from '@ascendo/runner/run/inlined';
import type { Share, SHARES } from '@ascendo/runner/sync';
import { Command, Option } from 'commander';

import { CONSEQUENCES } from './clean/consequences.ts';
import { importHtmlReporter } from './html.ts';
import { paint, paintError } from './style.ts';

/** Each level includes the ones before it. */
const SHARED = ['pins', 'results', 'transcripts'] as const satisfies typeof SHARES;

const SUITE = new Option(
	'--suite <directory>',
	'Suite directory, relative to the current directory.',
).default('evals');

const MARKETPLACE = new Option(
	'--marketplace <directory>',
	'Directory with .claude-plugin/marketplace.json, or one plugin, relative to the current directory.',
).default('.');

const styleTerm = styleText.bind(null, 'cyan');

// Subcommands inherit these styles. Commander drops them when the stream has no colors.
const asc = new Command('asc')
	.helpOption('-h, --help', 'Show the help of a command.')
	.configureHelp({
		styleTitle: styleText.bind(null, 'bold'),
		styleCommandText: styleTerm,
		styleSubcommandText: styleTerm,
		styleOptionText: styleTerm,
		styleArgumentText: styleTerm,
	})
	.configureOutput({
		outputError(text, write) {
			const [first = '', ...rest] = text.split('\n');
			write([paintError('red', first), ...rest].join('\n'));
		},
	});

asc.command('mcp')
	.description('Serve Ascendo over stdio. Requires @ascendo/mcp.')
	.action(async () => {
		const { serve } = await importMcpServer();
		const reporter = await importHtmlReporter();
		if (typeof reporter === 'undefined') return serve();
		serve(async () => await import('@ascendo/reporter-html/render'));
	});

async function importMcpServer() {
	try {
		return await import('@ascendo/mcp');
	} catch (error) {
		if (!Error.isError(error) || !('code' in error) || error.code !== 'ERR_MODULE_NOT_FOUND') {
			throw error;
		}
		return asc.error(
			`${error.message}\nTo install the MCP server, run \`pnpm add -D @ascendo/mcp\`.`,
		);
	}
}

asc.command('list')
	.addOption(SUITE)
	.addOption(MARKETPLACE)
	.description('List pending cases. Print one case ID per line.')
	.argument('[globs...]', 'Select cases by ID or group.')
	.action(async (globs, options) => {
		const { listCases } = await import('@ascendo/runner/list/inlined');
		const source = suiteSource(options);
		for (const id of await listCases({ ...source, globs })) stdout.write(`${id}\n`);
	});

asc.command('sync')
	.addOption(SUITE)
	.description(
		'Generate the server types in .ascendo/+local/+types/+servers.d.ts and the Git files of .ascendo/.',
	)
	.addOption(
		new Option(
			'--share <what>',
			'Choose what Git takes: only the pins, also the results without any quoted text, or also the transcripts.',
		)
			.choices(SHARED)
			.default('transcripts' as const),
	)
	.action(async ({ suite, share }) => {
		const { sync } = await import('@ascendo/runner/sync');
		const root = cwd();
		const { output, servers, tools } = await sync({
			root,
			suite: resolve(root, suite),
			share,
		});
		stdout.write(
			`${paint('green', 'Wrote')} \`${output}\` ${paint('dim', `(${servers} Servers, ${tools} Tools)`)}\nGit Takes: ${sharedText(share)}\n`,
		);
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
	// Check the choices against the Runner without loading evaluation for help.
	const scopes = ['all', 'baseline', 'plugin'] satisfies typeof REFRESH_SCOPES;
	return new Command(mode)
		.addOption(SUITE)
		.addOption(MARKETPLACE)
		.description(description)
		.argument(
			'[globs...]',
			'Run only the cases whose ID or group matches a glob, such as tracker or "*/search".',
		)
		.addOption(
			new Option(
				'--refresh <scope>',
				'Replace stored runs and their recordings for the selected cases in this scope.',
			).choices(scopes),
		)
		.action(async (globs, { refresh, ...paths }) => {
			const source = suiteSource(paths);
			using interrupt = new Interrupt();

			const { run } = await import('./run/index.ts');
			const options = { ...source, mode, globs, signal: interrupt.signal };
			process.exitCode = await run(
				typeof refresh === 'undefined' ? options : { ...options, refresh },
			);
		});
}

const pin = asc.command('pin').description('Manage the reference report of a Harness.');

pin.command('set')
	.description(
		'Set a Pin from a retained Pin or an eligible local report. The default is the latest eligible local report.',
	)
	.argument('<harness>', 'Harness ID.')
	.argument('[id]', 'Report ID or unique prefix.')
	.action(async (harness: string, prefix?: string) => {
		const { select } = await import('./pin.ts');
		await select(harness, prefix);
	});

pin.command('list')
	.description('List retained Pins by evaluation time and mark the current Pin.')
	.argument('<harness>', 'Harness ID.')
	.action(async (harness: string) => {
		const { list } = await import('./pin.ts');
		await list(harness);
	});

const clean = asc
	.command('clean')
	// An option after a subcommand belongs to the subcommand.
	.enablePositionalOptions()
	.description(
		'Show what each cleanup frees and what it costs. Without a subcommand, delete nothing.',
	)
	.addOption(SUITE)
	.addOption(MARKETPLACE)
	.action(async paths => {
		const { showCleanups } = await import('./clean/index.ts');
		await showCleanups(suiteSource(paths));
	});

// The help lists them from safe to costly.
addLocalCleanup('logs');
addSessionCleanup('unused');
addSessionCleanup('superseded');
addLocalCleanup('transcripts');

function addLocalCleanup(kind: 'logs' | 'transcripts') {
	clean
		.command(kind)
		.description(cleanupText(kind))
		.action(async () => {
			const { cleanSuite } = await import('./clean/index.ts');
			await cleanSuite({ kind, root: cwd() });
		});
}

function addSessionCleanup(kind: 'unused' | 'superseded') {
	clean
		.command(kind)
		.description(cleanupText(kind))
		.addOption(SUITE)
		.addOption(MARKETPLACE)
		.action(async paths => {
			const { cleanSuite } = await import('./clean/index.ts');
			await cleanSuite({ kind, ...suiteSource(paths) });
		});
}

function cleanupText(kind: Cleanup) {
	const { title, loss } = CONSEQUENCES[kind];
	return `${title}. ${loss}`;
}

/** What a level takes stands out. The rest recedes. */
function sharedText(share: Share) {
	const taken = SHARED.indexOf(share);
	const labels = SHARED.map((level, index) =>
		paint(index <= taken ? 'green' : 'dim', shareLabel(level)),
	);
	return labels.join(paint('dim', ', '));
}

function shareLabel(share: Share) {
	switch (share) {
		case 'pins':
			return 'Pins';
		case 'results':
			return 'Results';
		case 'transcripts':
			return 'Transcripts';
	}
}

interface SuitePaths {
	readonly suite: string;
	readonly marketplace: string;
}

function suiteSource({ suite, marketplace }: SuitePaths) {
	const root = cwd();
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
	const { formatError } = await import('@ascendo/core');
	asc.error(formatError(error));
}
