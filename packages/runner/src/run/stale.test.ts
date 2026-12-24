import { describe, expect, test } from 'vitest';

import { isStale, staleRunsOf, staleText } from './stale.ts';

const CURRENT = { run: '2', judge: '5' };

describe(isStale, () => {
	test('a session, a turn that it continues, or a vote of another version causes a Version Mismatch', () => {
		expect.assertions(4);

		expect(isStale({ run: ['2'], judge: ['5'] }, CURRENT)).toBe(false);
		expect(isStale({ run: ['2'], judge: [] }, CURRENT)).toBe(false);
		expect(isStale({ run: ['1', '2'], judge: ['5'] }, CURRENT)).toBe(true);
		expect(isStale({ run: ['2'], judge: ['4'] }, CURRENT)).toBe(true);
	});

	test('a downgrade causes a Version Mismatch too', () => {
		expect.assertions(1);

		expect(isStale({ run: ['3'], judge: ['5'] }, CURRENT)).toBe(true);
	});
});

describe(staleRunsOf, () => {
	test('counts the affected runs of each condition with the versions that are not current', () => {
		expect.assertions(1);

		expect(
			staleRunsOf(
				[
					{ condition: 'plugin', versions: { run: ['2'], judge: ['5'] } },
					{ condition: 'baseline', versions: { run: ['1', '2'], judge: ['5'] } },
					{ condition: 'baseline', versions: { run: ['0'], judge: ['4'] } },
					{ condition: 'baseline', versions: { run: ['2'], judge: ['5'] } },
				],
				CURRENT,
			),
		).toStrictEqual([
			{
				condition: 'baseline',
				stale: 2,
				finished: 3,
				versions: { run: ['0', '1'], judge: ['4'] },
			},
		]);
	});
});

describe(staleText, () => {
	test('names only the harness whose version changed', () => {
		expect.assertions(1);

		const text = staleText(
			{
				condition: 'baseline',
				stale: 3,
				finished: 5,
				versions: { run: ['0', '1'], judge: [] },
			},
			{
				settings: {
					run: { harness: 'claude', runtime: 'claude', settings: {} },
					judge: { harness: 'codex', runtime: 'codex', settings: {} },
				},
				versions: CURRENT,
			},
		);

		expect(text).toBe(
			'3 of 5 baseline runs have a Version Mismatch (sessions of `claude` `0`, `1`, now `2`).',
		);
	});
});
