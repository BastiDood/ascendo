import type { UnknownRecord } from 'type-fest';
import { describe, expect, test } from 'vitest';

import { InstallManifests, PluginLoadError } from './manifests.ts';

describe(InstallManifests, () => {
	const placed = { name: 'reviews', source: './', policy: { installation: 'AVAILABLE' } };

	test('keeps file manifests without MCP servers and skips marketplace fallback', () => {
		expect.assertions(1);

		const path = '.claude-plugin/plugin.json';
		const manifest = { name: 'reviews', skills: './skills/team' };
		const manifests = new Map([[path, { ...manifest, mcpServers: 'mcp.json' }]]);
		const { text } = new InstallManifests('reviews', manifests, {
			...placed,
			source: './plugins/reviews',
			skills: './skills/other',
		});
		expect(text).toStrictEqual({ stripped: new Map([[path, JSON.stringify(manifest)]]) });
	});

	test('uses the components of the marketplace entry as a fallback manifest', () => {
		expect.assertions(1);

		const entry = { ...placed, skills: ['./skills/a'], mcpServers: { issues: {} } };
		const { text } = new InstallManifests('reviews', new Map<string, UnknownRecord>(), entry);

		expect(text).toStrictEqual({
			stripped: new Map<string, string>(),
			entry: JSON.stringify({ skills: ['./skills/a'], name: 'reviews' }),
		});
	});

	test.for(['reviews', './a/../reviews'])(
		'rejects unsupported source %s at installation',
		source => {
			expect.assertions(1);

			const path = '.codex-plugin/plugin.json';
			const manifests = new Map([[path, { name: 'reviews' }]]);
			const prepared = new InstallManifests('reviews', manifests, { ...placed, source });

			expect(() => prepared.text).toThrow(PluginLoadError);
		},
	);

	test('rejects an entry that declares nothing', () => {
		expect.assertions(1);

		const prepared = new InstallManifests('reviews', new Map<string, UnknownRecord>(), placed);

		expect(() => prepared.text).toThrow(PluginLoadError);
	});
});
