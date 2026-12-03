import { describe, expect, test } from 'vitest';

import { conflictOf } from './guard.ts';

const TALLY = { runs: 3, total: 3 };

describe(conflictOf, () => {
	test('names the pinned cases that changed together with a plugin that they load', () => {
		expect.assertions(1);

		const conflict = conflictOf(pinOf({ p: 'p1', q: 'q1' }, { a: 'a1', b: 'b1', c: 'c1' }), {
			plugins: { p: 'p2', q: 'q1' },
			definitions: {
				a: { digest: 'a2', plugins: ['p', 'q'], shared: ['src/parse.ts'] },
				b: { digest: 'b2', plugins: ['q'], shared: [] },
				c: { digest: 'c1', plugins: ['p'], shared: ['src/other.ts'] },
			},
		});

		expect(conflict).toStrictEqual({
			report: 'pinned',
			cases: ['a'],
			plugins: ['p'],
			shared: ['src/parse.ts'],
		});
	});

	test('ignores new cases, removed cases, and plugins that the pin does not hold', () => {
		expect.assertions(1);

		const conflict = conflictOf(pinOf({ p: 'p1' }, { removed: 'r1', extended: 'e1' }), {
			plugins: { p: 'p1', added: 'x' },
			definitions: {
				created: { digest: 'n1', plugins: ['p'], shared: [] },
				extended: { digest: 'e2', plugins: ['added', 'p'], shared: [] },
			},
		});

		expect(conflict).toBeUndefined();
	});
});

function pinOf(plugins: Record<string, string>, definitions: Record<string, string>) {
	return {
		report: 'pinned',
		plugins,
		cases: Object.entries(definitions).map(([id, definition]) => ({
			id,
			definition,
			baseline: TALLY,
			plugin: TALLY,
		})),
	};
}
