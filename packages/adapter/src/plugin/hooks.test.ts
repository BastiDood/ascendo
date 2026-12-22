import { expect, test } from 'vitest';

import { hooksIn } from './hooks.ts';

const SHELL = 'python3 "$CLAUDE_PLUGIN_ROOT/hooks/check.py"';

test('lists the raw string of a command or its program with its arguments', () => {
	expect.assertions(1);

	const shell = { type: 'command', command: SHELL, timeout: 5 };
	const direct = { type: 'command', command: 'node', args: ['lint.js', '--fast'] };
	const events = {
		PreToolUse: [{ matcher: 'Read', hooks: [shell] }],
		Stop: [{ hooks: [direct] }],
	};
	expect(hooksIn([{ description: 'Checks', hooks: events }, events])).toStrictEqual([
		SHELL,
		['node', 'lint.js', '--fast'],
		SHELL,
		['node', 'lint.js', '--fast'],
	]);
});

test.for(['commandWindows', 'command_windows'])('lists `%s` on its own', key => {
	expect.assertions(1);

	const hook = { type: 'command', command: 'check.sh', [key]: 'check.cmd' };
	expect(hooksIn([{ hooks: { Stop: [{ hooks: [hook] }] } }])).toStrictEqual([
		'check.sh',
		'check.cmd',
	]);
});

test('needs no command from a hook that reads no plugin file', () => {
	expect.assertions(1);

	const hooks = [
		{ type: 'mcp_tool', server: 'orders', tool: 'log' },
		{ type: 'prompt', prompt: 'Is this safe?' },
		{ type: 'http', url: 'https://example.org' },
	];
	expect(hooksIn([{ hooks: { Stop: [{ hooks }] } }])).toStrictEqual([]);
});

test.for([
	['a hook that starts an agent', { Stop: [{ hooks: [{ type: 'agent', prompt: 'Check.' }] }] }],
	['a hook of an unknown kind', { Stop: [{ hooks: [{ type: 'script' }] }] }],
	['a file with modules', { modules: ['./register.js'], hooks: {} }],
	['a file of another shape', { Stop: 'a' }],
	['a missing file', null],
] as const)('is opaque for %s', ([, source]) => {
	expect.assertions(1);

	expect(hooksIn([source])).toBeNull();
});
