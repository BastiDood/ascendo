import { expect, test } from 'vitest';

import { hooksOfDeclaration, hooksOfFile } from './hooks.ts';

const SOURCE = 'hooks/hooks.json';
const SHELL = 'python3 "$CLAUDE_PLUGIN_ROOT/hooks/check.py"';

test('lists the texts of each command with its event', () => {
	expect.assertions(1);

	const shell = { type: 'command', command: SHELL, timeout: 5 };
	const direct = { type: 'command', command: 'node', args: ['lint.js', '--fast'] };
	const events = {
		PreToolUse: [{ matcher: 'Read', hooks: [shell] }],
		SessionEnd: [{ hooks: [direct] }],
	};
	expect(hooksOfFile({ description: 'Checks', hooks: events }, SOURCE).toArray()).toStrictEqual([
		{ source: SOURCE, texts: [SHELL], event: 'PreToolUse' },
		{ source: SOURCE, texts: ['node', 'lint.js', '--fast'] },
	]);
});

test('lists nothing for a hook that reads no plugin file unseen', () => {
	expect.assertions(1);

	const hooks = [
		{ type: 'agent', prompt: 'Check.' },
		{ type: 'mcp_tool', server: 'orders', tool: 'log' },
		{ type: 'prompt', prompt: 'Is this safe?' },
		{ type: 'http', url: 'https://example.org' },
	];
	expect(hooksOfFile({ hooks: { Stop: [{ hooks }] } }, SOURCE).toArray()).toStrictEqual([]);
});

test.for([`\${CLAUDE_PLUGIN_ROOT:-.}/x.py`, 'printenv CLAUDE_PLUGIN_ROOT'])(
	'gives no text for a command that hides the plugin root: %s',
	command => {
		expect.assertions(1);

		const events = { Stop: [{ hooks: [{ type: 'command', command }] }] };
		expect(hooksOfDeclaration(events, SOURCE).toArray()).toStrictEqual([
			{ source: SOURCE, texts: null, event: 'Stop' },
		]);
	},
);

test('gives no text for a hook of an unknown kind', () => {
	expect.assertions(1);

	expect(hooksOfDeclaration({ Stop: [{ hooks: [{ type: 'script' }] }] }).toArray()).toStrictEqual(
		[{ texts: null, event: 'Stop' }],
	);
});

test.for([
	['a file with modules', { modules: ['./register.js'], hooks: {} }],
	['a file with its events at the top', { Stop: [] }],
	['a file of another shape', { hooks: { Stop: 'a' } }],
	['a missing file', null],
] as const)('gives no text for %s', ([, value]) => {
	expect.assertions(1);

	expect(hooksOfFile(value, SOURCE).toArray()).toStrictEqual([{ source: SOURCE, texts: null }]);
});

test('gives no text for a declaration that nests its events like a file', () => {
	expect.assertions(1);

	expect(hooksOfDeclaration({ hooks: { Stop: [] } }, SOURCE).toArray()).toStrictEqual([
		{ source: SOURCE, texts: null },
	]);
});
