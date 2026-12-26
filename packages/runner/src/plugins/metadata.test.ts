import type { UnknownRecord } from 'type-fest';
import { describe, expect, test } from 'vitest';

import { hashListed } from './scope/metadata.ts';

const encoder = new TextEncoder();
const MANIFEST = { name: 'probe', version: '1.0.0', skills: './skills' };

describe(hashListed, () => {
	test.for(['.claude-plugin/plugin.json', '.codex-plugin/plugin.json'])(
		'ignores the format and the metadata of %s',
		path => {
			expect.assertions(3);

			const hash = hashManifest(path, MANIFEST);
			const released = { ...MANIFEST, version: '2.0.0', description: 'New.', author: {} };
			expect(hashManifest(path, released)).toBe(hash);
			expect(hashListed(path, encoder.encode(JSON.stringify(MANIFEST, null, 4)))).toBe(hash);
			expect(hashManifest(path, { ...released, unknown: true })).not.toBe(hash);
		},
	);

	test('covers a root `plugin.json` in full unless it is an Agent Plugins manifest', () => {
		expect.assertions(2);

		const released = { ...MANIFEST, version: '2.0.0' };
		expect(hashManifest('plugin.json', released)).not.toBe(
			hashManifest('plugin.json', MANIFEST),
		);
		const $schema = 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json';
		expect(hashManifest('plugin.json', { ...released, $schema })).toBe(
			hashManifest('plugin.json', { ...MANIFEST, $schema }),
		);
	});
});

function hashManifest(path: string, manifest: UnknownRecord) {
	return hashListed(path, encoder.encode(JSON.stringify(manifest)));
}
