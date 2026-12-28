import { join } from 'node:path';

import { describe, expect, test } from 'vitest';

import { commandOf, declarationsOf } from './index.ts';

const AGENT_SCHEMA = 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json';

describe(declarationsOf, () => {
	test('reads no Codex manifest beside an Agent Plugins manifest', () => {
		expect.assertions(1);

		const manifests = new Map([
			['plugin.json', { $schema: AGENT_SCHEMA, name: 'probe' }],
			['.codex-plugin/plugin.json', { interface: { displayName: 'Probe' } }],
			['.claude-plugin/plugin.json', { name: 'probe' }],
		]);
		const formats = declarationsOf('probe', manifests).map(({ format }) => format);
		expect(formats).toStrictEqual(['agent', 'claude']);
	});

	test('reads a root plugin.json without an Agent Plugins schema as no manifest', () => {
		expect.assertions(1);

		const manifests = new Map([
			['plugin.json', { name: 'other' }],
			['.codex-plugin/plugin.json', { name: 'probe' }],
		]);
		const formats = declarationsOf('probe', manifests).map(({ format }) => format);
		expect(formats).toStrictEqual(['codex']);
	});
});

describe(commandOf, () => {
	const FILE = '.claude-plugin/plugin.json';
	const PLAIN = declarationsOf('probe', new Map([[FILE, { name: 'probe' }]]));

	test('finds a command below `commands/` in any letter case', () => {
		expect.assertions(2);
		expect(commandOf(['skills/a/SKILL.md', 'commands/git/push.md'], PLAIN)).toBe(
			'commands/git/push.md',
		);
		expect(commandOf(['Commands/Ship.MD'], PLAIN)).toBe('Commands/Ship.MD');
	});

	test('finds the manifest that names commands elsewhere', () => {
		expect.assertions(1);
		const manifest = { name: 'probe', commands: './extra/ship.md' };
		const declarations = declarationsOf('probe', new Map([[FILE, manifest]]));
		expect(commandOf(['extra/ship.md'], declarations)).toBe(join('probe', FILE));
	});

	test('ignores a file that no Harness loads as a command', () => {
		expect.assertions(1);
		expect(commandOf(['commands/run.sh', 'skills/a/commands/b.md'], PLAIN)).toBeUndefined();
	});
});
