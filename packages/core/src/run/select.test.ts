import { describe, expect, test } from 'vitest';

import { selectCases, UnmatchedGlobError } from './select.ts';

const CASES = ['greet', 'tracker-x/stale', 'tracker/create', 'tracker/search/stale'].map(id => ({
	id,
}));

describe(selectCases, () => {
	test('selects every case without a glob', () => {
		expect.assertions(1);

		expect(idsOf([])).toStrictEqual(CASES.map(({ id }) => id));
	});

	test('selects the cases whose ID or group matches the glob', () => {
		expect.assertions(1);

		expect(idsOf(['tracker/*'])).toStrictEqual(['tracker/create', 'tracker/search/stale']);
	});

	test('selects a case once, in the order of the suite, when several globs match it', () => {
		expect.assertions(1);

		expect(idsOf(['tracker/create', 'tracker', 'greet'])).toStrictEqual([
			'greet',
			'tracker/create',
			'tracker/search/stale',
		]);
	});

	test('rejects a glob that matches no case, even beside one that does', () => {
		expect.assertions(1);

		expect(() => idsOf(['greet', 'stale'])).toThrow(new UnmatchedGlobError('stale'));
	});
});

function idsOf(globs: readonly string[]) {
	return selectCases(CASES, globs).map(({ id }) => id);
}
