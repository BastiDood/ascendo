#!/usr/bin/env -S node --experimental-import-text
import { resolve } from 'node:path';
import process, { cwd, stdout } from 'node:process';

import type { Mode, REFRESH_SCOPES } from '@ascendo/runner/run/inlined';
import { Command, Option } from 'commander';

import { importHtmlReporter } from './html.ts';

const SUITE = new Option(
	'--suite <directory>',
	'Suite directory, relative to the current directory.',
).default('evals');

const MARKETPLACE = new Option(
	'--marketplace <directory>',
	'Directory with .claude-plugin/marketplace.json, or one plugin, relative to the current directory.',
).default('.');

const asc = new Command('asc');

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
	.description('Generate the server types in .ascendo/local/types/servers.d.ts.')
	.action(async ({ suite }) => {
		const { sync } = await import('@ascendo/runner/sync');
		const root = cwd();
		const { output, servers, tools } = await sync({ root, suite: resolve(root, suite) });
		stdout.write(`Wrote \`${output}\` (${servers} servers, ${tools} tools).\n`);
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

asc.command('clean')
	.addOption(SUITE)
	.addOption(MARKETPLACE)
	.description(
		'Delete the reports, their HTML pages, the raw session logs, the leftovers of interrupted writes, and the stored sessions that the current suite no longer uses. The pins stay.',
	)
	.option(
		'--aggressive',
		'Keep only the stored sessions that the next run reuses and the plans of a full run of the whole suite. A revert of a plugin then runs its sessions again.',
		false,
	)
	.action(async ({ aggressive, ...paths }) => {
		const { cleanSuite } = await import('./clean/index.ts');
		await cleanSuite({ ...suiteSource(paths), aggressive });
	});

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
