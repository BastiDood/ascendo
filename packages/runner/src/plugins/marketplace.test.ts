import { resolve } from 'node:path';

import { PluginSourceError } from '@ascendo/adapter/plugin';
import { describe, expect, test } from 'vitest';

import { directoryOfEntry } from './marketplace.ts';

const ROOT = resolve('market');

describe(directoryOfEntry, () => {
	test('finds a path from the marketplace and a bare name below its plugin root', () => {
		expect.assertions(4);

		const metadata = { pluginRoot: './plugins' };

		expect(directoryOfEntry(ROOT, {}, entryOf('./'))).toBe(ROOT);
		expect(directoryOfEntry(ROOT, { metadata }, entryOf('.'))).toBe(ROOT);
		expect(directoryOfEntry(ROOT, { metadata }, entryOf('./reviews'))).toBe(
			resolve(ROOT, 'reviews'),
		);
		expect(directoryOfEntry(ROOT, { metadata }, entryOf('reviews'))).toBe(
			resolve(ROOT, 'plugins', 'reviews'),
		);
	});

	test('rejects what no offline run can load', () => {
		expect.assertions(4);

		const remote = { name: 'reviews', source: { source: 'github', repo: 'org/reviews' } };
		const metadata = { pluginRoot: '../plugins' };

		expect(() => directoryOfEntry(ROOT, {}, remote)).toThrow(PluginSourceError);
		expect(() => directoryOfEntry(ROOT, {}, entryOf('reviews'))).toThrow(PluginSourceError);
		expect(() => directoryOfEntry(ROOT, {}, entryOf('./../reviews'))).toThrow(
			PluginSourceError,
		);
		expect(() => directoryOfEntry(ROOT, { metadata }, entryOf('reviews'))).toThrow(
			PluginSourceError,
		);
	});
});

function entryOf(source: string) {
	return { name: 'reviews', source };
}
