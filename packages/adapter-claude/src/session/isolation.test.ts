import { describe, expect, test } from 'vitest';

import { isolationOf } from './isolation.ts';

const TEMP = '/tmp';
const HOST_HOME = '/host';
const HOME = '/tmp/ascendo-a/claude/agents/0123456789abcdef';
const STATE = '/tmp/ascendo-a/claude/agents/+state/0123456789abcdef';
const PLUGINS = [
	{ root: '/tmp/ascendo-a/+plugins/tracker' },
	{ root: '/tmp/ascendo-a/+plugins/notes' },
];
const ROOTS = PLUGINS.map(({ root }) => root);

describe(isolationOf, () => {
	test('requires the sandbox for an explicit host policy', () => {
		expect.assertions(2);
		const directories = {
			home: HOME,
			cwd: `${HOME}/workspace`,
			state: STATE,
			plugins: PLUGINS,
		};
		const machine = { temp: TEMP, hostHome: HOST_HOME };
		const hosts = ['registry.npmjs.org'];
		const { settings } = isolationOf({ ...machine, platform: 'linux' }, directories, hosts);
		expect(settings).toMatchObject({
			sandbox: { network: { allowedDomains: hosts, strictAllowlist: true } },
		});
		expect(() => isolationOf({ ...machine, platform: 'win32' }, directories, [])).toThrow(
			'WSL2',
		);
	});

	test('keeps the file tools in the working directory and leaves shell commands unsandboxed on native Windows', () => {
		expect.assertions(1);

		const temp = String.raw`C:\Users\a\AppData\Local\Temp`;
		const roots = [String.raw`${temp}\ascendo-a\+plugins\tracker`];
		const isolation = isolationOf(
			{ platform: 'win32', temp, hostHome: HOST_HOME },
			{
				cwd: String.raw`${temp}\workspace`,
				home: String.raw`${temp}\ascendo-a\claude\agents\0123456789abcdef`,
				state: String.raw`${temp}\ascendo-a\claude\agents\+state\0123456789abcdef`,
				plugins: roots.map(root => ({ root })),
			},
		);

		expect(isolation).toStrictEqual({
			settings: {
				permissions: {
					workingDirectoriesAsGiven: [String.raw`${temp}\workspace`],
					blockReadsOutsideWorkingDirectories: true,
					blockWritesOutsideWorkingDirectories: true,
					blockReadsExemptPaths: roots,
					allow: ['Read(//c/Users/a/AppData/Local/Temp/ascendo-a/+plugins/tracker/**)'],
				},
			},
			env: {},
		});
	});

	test.for(['linux', 'darwin'] as const)(
		'sandboxes shell commands into the directories of the session and its plugins on %s',
		platform => {
			expect.assertions(1);

			const isolation = isolationOf(
				{ platform, temp: TEMP, hostHome: HOST_HOME },
				{ home: HOME, cwd: `${HOME}/workspace`, state: STATE, plugins: PLUGINS },
			);

			expect(isolation).toStrictEqual({
				settings: {
					permissions: {
						workingDirectoriesAsGiven: [`${HOME}/workspace`],
						blockReadsOutsideWorkingDirectories: true,
						blockWritesOutsideWorkingDirectories: true,
						blockReadsExemptPaths: ROOTS,
						allow: [
							'Read(//tmp/ascendo-a/+plugins/tracker/**)',
							'Read(//tmp/ascendo-a/+plugins/notes/**)',
						],
					},
					sandbox: {
						enabled: true,
						failIfUnavailable: true,
						allowUnsandboxedCommands: false,
						network: { allowedDomains: [], strictAllowlist: true },
						filesystem: {
							denyRead: [TEMP, HOST_HOME],
							denyWrite: ROOTS,
							allowRead: [HOME, STATE, ...ROOTS],
						},
					},
				},
				env: { TMPDIR: `${HOME}/.tmp` },
			});
		},
	);
});
