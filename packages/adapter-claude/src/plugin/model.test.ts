import { describe, expect, test } from 'vitest';

import { model } from './model.ts';

const MANIFEST = '.claude-plugin/plugin.json';

describe(model, () => {
	test('rejects a plugin that Claude Code would name by another directory', () => {
		expect.assertions(1);

		expect(() => model(pluginOf('other', []))).toThrow(
			expect.objectContaining({
				name: 'PluginDirectoryError',
				plugin: 'probe',
				directory: 'other',
			}),
		);
	});

	test('accepts a plugin that a manifest or an entry names, or that is in its own directory', () => {
		expect.assertions(3);

		expect(() => model(pluginOf('other', [MANIFEST]))).not.toThrow();
		expect(() => model({ ...pluginOf('other', []), entry: { name: 'probe' } })).not.toThrow();
		expect(() => model(pluginOf('probe', []))).not.toThrow();
	});
});

function pluginOf(directory: string, files: readonly string[]) {
	return {
		name: 'probe',
		directory,
		files: new Map(files.map(file => [file, new Uint8Array()])),
	};
}
