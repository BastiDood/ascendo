import { describe, expect, test } from 'vitest';

import {
	checkFakes,
	MissingFakeServerError,
	pluginSetOf,
	serversFor,
	UnknownFakeServerError,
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
	test('requires a fake for every server of a plugin under test, and only for those', () => {
		expect.assertions(3);

		const fakes = [{ id: 'plugin:reviews:tracker', plugin: 'reviews' }, { id: 'clock' }];

		expect(() => {
			checkFakes(PLUGINS, new Set(['reviews', 'workflows']), fakes);
		}).not.toThrow();
		expect(() => {
			checkFakes(PLUGINS, new Set(['remote']), fakes);
		}).toThrow(MissingFakeServerError);
		expect(() => {
			checkFakes(PLUGINS, new Set<string>(), [
				{ id: 'plugin:reviews:github', plugin: 'reviews' },
			]);
		}).toThrow(UnknownFakeServerError);
	});
});

describe(serversFor, () => {
	test('keeps the user servers and the fakes of the loaded plugins', () => {
		expect.assertions(1);

		const servers = [
			{ id: 'clock' },
			{ id: 'plugin:reviews:tracker', plugin: 'reviews' },
			{ id: 'plugin:remote:github', plugin: 'remote' },
		];

		expect(serversFor(servers, ['reviews']).map(({ id }) => id)).toStrictEqual([
			'clock',
			'plugin:reviews:tracker',
		]);
	});
});
