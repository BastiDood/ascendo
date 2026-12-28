import { describe, expect, test } from 'vitest';

import { PluginSourceError } from '#plugins/index.ts';

import {
	checkCommands,
	checkFakes,
	scopesOf,
	MissingFakeServerError,
	pluginSetOf,
	UnknownPluginError,
	UnsupportedCommandError,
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
			pluginSetOf('Case a', [], known, ['workflows', 'reviews', 'workflows']),
		).toStrictEqual(['reviews', 'workflows']);
		expect(pluginSetOf('Case a', ['reviews'], known)).toStrictEqual(['reviews']);
	});

	test('rejects a plugin that the source does not provide', () => {
		expect.assertions(1);

		expect(() => pluginSetOf('Case a', [], new Set(['reviews']), ['nope'])).toThrow(
			UnknownPluginError,
		);
	});
});

describe(checkFakes, () => {
	test('requires a fake of the same name for every server of a plugin under test', () => {
		expect.assertions(2);

		const fakes = new Set(['tracker', 'clock']);

		expect(() => {
			checkFakes(new Set(['reviews', 'workflows']), fakes, PLUGINS);
		}).not.toThrow();
		expect(() => {
			checkFakes(new Set(['remote']), fakes, PLUGINS);
		}).toThrow(MissingFakeServerError);
	});
});

describe(checkCommands, () => {
	test('rejects a command of a plugin under test and leaves any other plugin alone', () => {
		expect.assertions(2);

		const plugins = [...PLUGINS, { name: 'legacy', servers: [], command: 'commands/ship.md' }];
		expect(() => {
			checkCommands(new Set(['reviews']), plugins);
		}).not.toThrow();
		expect(() => {
			checkCommands(new Set(['reviews', 'legacy']), plugins);
		}).toThrow(UnsupportedCommandError);
	});
});

describe(scopesOf, () => {
	const FILES = { name: 'probe', directory: 'probe', files: new Map<string, Uint8Array>() };
	const SURFACE = { excerpts: [], startup: { commands: [], programs: [] }, roots: [] };

	test('names the harness that rejects a plugin and gives its reason as the cause', () => {
		expect.assertions(2);

		const reason = new PluginSourceError('probe', 'is in the directory `other`.');
		const rejecting = {
			id: 'claude',
			scope() {
				throw reason;
			},
		};
		const accepting = { id: 'codex', scope: () => SURFACE };

		expect(() => {
			scopesOf(FILES, [accepting]);
		}).not.toThrow();
		expect(() => {
			scopesOf(FILES, [accepting, rejecting]);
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
