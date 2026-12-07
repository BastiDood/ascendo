import { describe, expect, test } from 'vitest';

import { declarationsOf } from './index.ts';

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
