import { describe, expect, test } from 'vitest';

import { isolationOf } from './isolation.ts';

const TEMP = '/tmp';
const HOME = '/tmp/ascendo-a/claude/agents/0123456789abcdef';
const STATE = '/tmp/ascendo-a/claude/agents/+state/0123456789abcdef';
const PLUGINS = [
	{ root: '/tmp/ascendo-a/+plugins/tracker' },
	{ root: '/tmp/ascendo-a/+plugins/notes' },
];
const ROOTS = PLUGINS.map(({ root }) => root);
const PERMISSIONS = {
	blockReadsOutsideWorkingDirectories: true,
	blockWritesOutsideWorkingDirectories: true,
	blockReadsExemptPaths: ROOTS,
};

describe(isolationOf, () => {
	test('keeps the file tools in the working directory and leaves shell commands unsandboxed on native Windows', () => {
		expect.assertions(1);

		const isolation = isolationOf(
			{ platform: 'win32', temp: String.raw`C:\Users\a\AppData\Local\Temp` },
			{ home: HOME, state: STATE, plugins: PLUGINS },
		);

		expect(isolation).toStrictEqual({ settings: { permissions: PERMISSIONS }, env: {} });
	});

	test.for(['linux', 'darwin'] as const)(
		'sandboxes shell commands into the directories of the session and its plugins on %s',
		platform => {
			expect.assertions(1);

			const isolation = isolationOf(
				{ platform, temp: TEMP },
				{ home: HOME, state: STATE, plugins: PLUGINS },
			);

			expect(isolation).toStrictEqual({
				settings: {
					permissions: PERMISSIONS,
					sandbox: {
						enabled: true,
						failIfUnavailable: true,
						allowUnsandboxedCommands: false,
						network: { allowedDomains: [], strictAllowlist: true },
						filesystem: {
							denyRead: [TEMP],
							allowRead: [HOME, STATE, ...ROOTS],
						},
					},
				},
				env: { TMPDIR: `${HOME}/.tmp` },
			});
		},
	);
});
