import { describe, expect, test } from 'vitest';

import { PluginSourceError } from '#run/plugin/index.ts';

import {
	checkFakes,
	checkModels,
	MissingFakeServerError,
	pluginSetOf,
	UnknownPluginError,
} from './plugins.ts';

const PLUGINS = [
	{ name: 'reviews', servers: ['tracker'] },
	{ name: 'workflows', servers: [] },
	{ name: 'remote', servers: ['github'] },
];

describe(pluginSetOf, () => {
	test('takes the declared set, sorted and unique, or else the fallback', () => {
		expect.assertions(2);

		const known = new Set(['reviews', 'workflows']);

		expect(
			pluginSetOf('Case a', ['workflows', 'reviews', 'workflows'], [], known),
		).toStrictEqual(['reviews', 'workflows']);
		expect(pluginSetOf('Case a', void 0, ['reviews'], known)).toStrictEqual(['reviews']);
	});

	test('rejects a plugin that the source does not provide', () => {
		expect.assertions(1);

		expect(() => pluginSetOf('Case a', ['nope'], [], new Set(['reviews']))).toThrow(
			UnknownPluginError,
		);
	});
});

describe(checkFakes, () => {
	test('requires a fake of the same name for every server of a plugin under test', () => {
		expect.assertions(2);

		const fakes = new Set(['tracker', 'clock']);

		expect(() => {
			checkFakes(PLUGINS, new Set(['reviews', 'workflows']), fakes);
		}).not.toThrow();
		expect(() => {
			checkFakes(PLUGINS, new Set(['remote']), fakes);
		}).toThrow(MissingFakeServerError);
	});
});

describe(checkModels, () => {
	const FILES = { name: 'probe', directory: 'probe', files: new Map<string, Uint8Array>() };
	const SURFACE = { units: [], executes: false, roots: [] };

	test('names the harness that rejects a plugin, with its reason as the cause', () => {
		expect.assertions(2);

		const reason = new PluginSourceError('probe', 'is in the directory `other`.');
		const rejecting = {
			id: 'claude',
			model() {
				throw reason;
			},
		};
		const accepting = { id: 'codex', model: () => SURFACE };

		expect(() => {
			checkModels([accepting], [FILES]);
		}).not.toThrow();
		expect(() => {
			checkModels([accepting, rejecting], [FILES]);
		}).toThrow(
			expect.objectContaining({
				name: 'PluginRejectedError',
				harness: 'claude',
				plugin: 'probe',
				cause: reason,
			}),
		);
	});
});
