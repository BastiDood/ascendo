import { describe, expect, test } from 'vitest';

import { isolationOf } from './isolation.ts';

const TEMP = '/tmp';
const HOST_HOME = '/host';
const HOME = '/tmp/ascendo-a/claude/+agents/0123456789abcdef';
const AGENT_TEMP = `${HOME}/+tmp`;
const STATE = '/tmp/ascendo-a/claude/+agents/+state/0123456789abcdef';
const PLUGINS = [
	{ root: '/tmp/ascendo-a/+plugins/tracker' },
	{ root: '/tmp/ascendo-a/+plugins/notes' },
];
const ROOTS = PLUGINS.map(({ root }) => root);

describe(isolationOf, () => {
	const vote = {
		kind: 'judge',
		options: { cwd: `${HOME}/+run` },
		temp: `${HOME}/+tmp/vote-a`,
	} as const;

	test('keeps Vote file tools scoped without a sandbox on native Windows', () => {
		expect.assertions(1);
		const temp = String.raw`C:\Users\a\AppData\Local\Temp`;
		const home = String.raw`${temp}\ascendo-a\claude\+judges\attempt-a`;
		const windowsVote = {
			kind: 'judge',
			options: { cwd: String.raw`${home}\+run` },
			temp: String.raw`${home}\+tmp\vote-a`,
		} as const;
		expect(
			isolationOf({ platform: 'win32', temp, hostHome: HOST_HOME }, windowsVote),
		).toStrictEqual({
			permissions: {
				workingDirectoriesAsGiven: [windowsVote.options.cwd, windowsVote.temp],
				blockReadsOutsideWorkingDirectories: true,
				blockWritesOutsideWorkingDirectories: true,
				additionalDirectories: [windowsVote.temp],
				allow: [
					'Edit(//c/Users/a/AppData/Local/Temp/ascendo-a/claude/+judges/attempt-a/+tmp/vote-a/**)',
				],
				deny: [
					'Edit(//c/Users/a/AppData/Local/Temp/ascendo-a/claude/+judges/attempt-a/+run/**)',
				],
			},
		});
	});

	test.for(['linux', 'darwin'] as const)(
		'keeps Votes offline and protects evidence on %s',
		platform => {
			expect.assertions(1);
			expect(isolationOf({ platform, temp: TEMP, hostHome: HOST_HOME }, vote)).toMatchObject({
				sandbox: {
					enabled: true,
					failIfUnavailable: true,
					allowUnsandboxedCommands: false,
					network: { allowedDomains: [], strictAllowlist: true },
					filesystem: {
						denyRead: [TEMP, HOST_HOME],
						allowRead: [vote.options.cwd, vote.temp],
						denyWrite: [vote.options.cwd],
						allowWrite: [vote.temp],
					},
				},
			});
		},
	);

	test('requires the sandbox for offline and restricted shell access', () => {
		expect.assertions(4);
		const directories = {
			kind: 'agent' as const,
			home: HOME,
			temp: AGENT_TEMP,
			options: { cwd: `${HOME}/+workspace` },
			state: STATE,
			plugins: PLUGINS,
		};
		const machine = { temp: TEMP, hostHome: HOST_HOME };
		expect(() =>
			isolationOf(
				{ ...machine, platform: 'win32' },
				{ ...directories, allowedDomains: ['example.org'] },
			),
		).toThrow('WSL2');
		expect(
			isolationOf(
				{ ...machine, platform: 'linux' },
				{ ...directories, allowedDomains: null },
			),
		).toMatchObject({
			sandbox: {
				enabled: true,
				allowUnsandboxedCommands: false,
				network: { allowedDomains: [], strictAllowlist: false },
			},
		});
		const hosts = ['registry.npmjs.org'];
		const settings = isolationOf(
			{ ...machine, platform: 'linux' },
			{ ...directories, allowedDomains: hosts },
		);
		expect(settings).toMatchObject({
			sandbox: { network: { allowedDomains: hosts, strictAllowlist: true } },
		});
		expect(() =>
			isolationOf({ ...machine, platform: 'win32' }, { ...directories, allowedDomains: [] }),
		).toThrow('WSL2');
	});

	test.for([{}, { allowedDomains: null }] as const)(
		'keeps file tools scoped on native Windows with %o',
		network => {
			expect.assertions(1);

			const temp = String.raw`C:\Users\a\AppData\Local\Temp`;
			const home = String.raw`${temp}\ascendo-a\claude\+agents\0123456789abcdef`;
			const agentTemp = String.raw`${home}\+tmp`;
			const roots = [String.raw`${temp}\ascendo-a\+plugins\tracker`];
			const isolation = isolationOf(
				{ platform: 'win32', temp, hostHome: HOST_HOME },
				{
					kind: 'agent',
					...network,
					options: { cwd: String.raw`${temp}\+workspace` },
					home,
					temp: agentTemp,
					state: String.raw`${temp}\ascendo-a\claude\+agents\+state\0123456789abcdef`,
					plugins: roots.map(root => ({ root })),
				},
			);

			expect(isolation).toStrictEqual({
				permissions: {
					workingDirectoriesAsGiven: [String.raw`${temp}\+workspace`],
					blockReadsOutsideWorkingDirectories: true,
					blockWritesOutsideWorkingDirectories: true,
					blockReadsExemptPaths: [agentTemp, ...roots],
					allow: [
						'Read(//c/Users/a/AppData/Local/Temp/ascendo-a/claude/+agents/0123456789abcdef/+tmp/**)',
						'Read(//c/Users/a/AppData/Local/Temp/ascendo-a/+plugins/tracker/**)',
					],
				},
			});
		},
	);

	test.for(['linux', 'darwin'] as const)(
		'sandboxes shell commands into the directories of the session and its plugins on %s',
		platform => {
			expect.assertions(1);

			const isolation = isolationOf(
				{ platform, temp: TEMP, hostHome: HOST_HOME },
				{
					kind: 'agent',
					home: HOME,
					temp: AGENT_TEMP,
					options: { cwd: `${HOME}/+workspace` },
					state: STATE,
					plugins: PLUGINS,
				},
			);

			expect(isolation).toStrictEqual({
				permissions: {
					workingDirectoriesAsGiven: [`${HOME}/+workspace`],
					blockReadsOutsideWorkingDirectories: true,
					blockWritesOutsideWorkingDirectories: true,
					blockReadsExemptPaths: [AGENT_TEMP, ...ROOTS],
					allow: [
						'Read(//tmp/ascendo-a/claude/+agents/0123456789abcdef/+tmp/**)',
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
			});
		},
	);
});
