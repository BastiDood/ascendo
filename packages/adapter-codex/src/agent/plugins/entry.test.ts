import { describe, expect, test } from 'vitest';

import { checkSource, manifestOfEntry, PluginLoadError } from './entry.ts';

describe(checkSource, () => {
	test('accepts only a path that Codex finds without a plugin root', () => {
		expect.assertions(4);

		expect(() => checkSource('reviews', { source: './' })).not.toThrow();
		expect(() => checkSource('reviews', { source: './plugins/reviews' })).not.toThrow();
		expect(() => checkSource('reviews', { source: 'reviews' })).toThrow(PluginLoadError);
		expect(() => checkSource('reviews', { source: './a/../reviews' })).toThrow(PluginLoadError);
	});
});

describe(manifestOfEntry, () => {
	const placed = { name: 'reviews', source: './', policy: { installation: 'AVAILABLE' } };

	test('keeps the components and no MCP server', () => {
		expect.assertions(1);

		const entry = { ...placed, skills: ['./skills/a'], mcpServers: { issues: {} } };

		expect(manifestOfEntry('reviews', entry)).toStrictEqual({
			name: 'reviews',
			skills: ['./skills/a'],
		});
	});

	test('rejects an entry that declares nothing', () => {
		expect.assertions(1);

		expect(() => manifestOfEntry('reviews', placed)).toThrow(PluginLoadError);
	});
});
