import { mkdtempDisposable, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { assert, describe, expect, test } from 'vitest';

import { credentialsFrom } from './credentials.ts';
import { executionEnvironment } from './environment.ts';
import { bridgeDirectory, sessionEnvironment } from './session/index.ts';

const HOST = {
	PATH: '/tools:/usr/bin',
	SHELL: '/bin/bash',
	HOME: '/host',
	USERPROFILE: '/profile',
	TEMP: '/temp',
	TMPDIR: '/tmp',
	ANTHROPIC_API_KEY: 'key',
	CLAUDE_CODE_OAUTH_TOKEN: 'token',
	CLAUDE_CODE_SUBPROCESS_ENV_SCRUB: '0',
	ANTHROPIC_BASE_URL: 'https://example.org',
	HTTPS_PROXY: 'proxy',
	LANG: 'en',
	TZ: 'UTC',
};

test('keeps executable discovery alongside the selected credential and private Session paths', () => {
	expect.assertions(1);
	const credentials = credentialsFrom(HOST);
	const execution = executionEnvironment(HOST, 'linux');
	const paths = { home: 'private', temp: 'scratch' };
	expect(
		sessionEnvironment({ credentials, execution, experimentalEnvScrubbing: false }, paths),
	).toStrictEqual({
		PATH: '/tools:/usr/bin',
		SHELL: '/bin/bash',
		ANTHROPIC_API_KEY: 'key',
		CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
		CLAUDE_CODE_DISABLE_REFUSAL_FALLBACK: '1',
		CLAUDE_CODE_DISABLE_TERMINAL_TITLE: '1',
		CLAUDE_CODE_SYNC_PLUGIN_INSTALL: '1',
		CLAUDE_CODE_SUBPROCESS_ENV_SCRUB: '0',
		CLAUDE_CONFIG_DIR: join('private', '.claude'),
		CLAUDE_CODE_PROJECT_DIR_NAME: 'session',
		HOME: 'private',
		USERPROFILE: 'private',
		TMPDIR: 'scratch',
		TMP: 'scratch',
		TEMP: 'scratch',
		CLAUDE_CODE_TMPDIR: 'scratch',
	});
});

test('only Linux needs a short socket path measured in bytes', async () => {
	expect.assertions(3);
	const long = '/\u00E9'.repeat(17);
	await expect(bridgeDirectory(long, 'linux')).rejects.toThrow('TMPDIR');
	await expect(bridgeDirectory(long, 'darwin')).resolves.toBeUndefined();
	await expect(bridgeDirectory(long, 'win32')).resolves.toBeUndefined();
});

test.runIf(process.platform === 'linux')(
	'concurrent Sessions use short private bridges outside scratch',
	async () => {
		expect.hasAssertions();
		await using root = await mkdtempDisposable('/tmp/ascendo-');
		const credentials = credentialsFrom(HOST);
		const home = join(root.path, 'a'.repeat(80));
		const temp = join(home, '+tmp', 'vote-a');
		const paths = new Set<string>();
		{
			await using resources = new AsyncDisposableStack();
			await Promise.all(
				Array.from({ length: 24 }, async () => {
					const bridge = resources.use(await bridgeDirectory(root.path, 'linux'));
					assert.isDefined(bridge);
					const { TMPDIR, CLAUDE_CODE_TMPDIR, TMP, TEMP } = sessionEnvironment(
						{ credentials, execution: {}, experimentalEnvScrubbing: false },
						{ home, temp },
						bridge.path,
					);
					expect([CLAUDE_CODE_TMPDIR, TMP, TEMP]).toStrictEqual([temp, temp, temp]);
					paths.add(TMPDIR);
					await writeFile(join(TMPDIR, 'socket'), '', { flag: 'wx' });
				}),
			);
			expect(paths.size).toBe(24);
			expect(paths.values().every(path => Buffer.byteLength(path) <= 64)).toBe(true);
			await expect(readdir(root.path)).resolves.toHaveLength(24);
		}
		await expect(readdir(root.path)).resolves.toStrictEqual([]);
	},
);

test('enables `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB` independently of the host', () => {
	expect.assertions(1);
	const credentials = credentialsFrom(HOST);
	const execution = executionEnvironment(HOST, 'linux');
	const { CLAUDE_CODE_SUBPROCESS_ENV_SCRUB } = sessionEnvironment(
		{ credentials, execution, experimentalEnvScrubbing: true },
		{ home: 'private', temp: 'scratch' },
	);
	expect(CLAUDE_CODE_SUBPROCESS_ENV_SCRUB).toBe('1');
});

describe(executionEnvironment, () => {
	test('keeps only executable discovery variables on Unix', () => {
		expect.assertions(2);
		expect(executionEnvironment({ ...HOST, ComSpec: 'cmd.exe' }, 'linux')).toStrictEqual({
			PATH: '/tools:/usr/bin',
			SHELL: '/bin/bash',
		});
		expect(executionEnvironment({ Path: 'ignored' }, 'darwin')).toStrictEqual({});
	});

	test('passes each Windows name once and keeps an explicit Git Bash path', () => {
		expect.assertions(3);
		const bash = String.raw`D:\Other Git\bin\bash.exe`;
		const windows = {
			Path: String.raw`D:\tools`,
			SYSTEMROOT: String.raw`C:\Windows`,
			COMSPEC: 'cmd.exe',
			PathExt: '.EXE;.CMD',
			CLAUDE_CODE_GIT_BASH_PATH: bash,
		};
		expect(executionEnvironment(windows, 'win32')).toStrictEqual({
			PATH: String.raw`D:\tools`,
			SystemRoot: String.raw`C:\Windows`,
			ComSpec: 'cmd.exe',
			PATHEXT: '.EXE;.CMD',
			CLAUDE_CODE_GIT_BASH_PATH: bash,
		});
		expect(executionEnvironment({ Path: 'other', ...HOST }, 'win32')).toStrictEqual({
			PATH: HOST.PATH,
		});
		const copy: NodeJS.ProcessEnv = { Path: 'tools' };
		expect(executionEnvironment({ ...copy, PATH: copy.PATH }, 'win32')).toStrictEqual({
			PATH: 'tools',
		});
	});
});
