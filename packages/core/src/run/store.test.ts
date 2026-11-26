import { describe, expect, test } from 'vitest';

import { staleDirectories } from './store.ts';

describe(staleDirectories, () => {
	test('drops unused attempts whole and unused steps of used attempts', () => {
		expect.assertions(1);

		const entries = [
			{ path: 'a/1', attempt: 'a/1' },
			{ path: 'a/1/grades/new', attempt: 'a/1' },
			{ path: 'a/1/grades/old', attempt: 'a/1' },
			{ path: 'a/1/judges/old', attempt: 'a/1' },
			{ path: 'a/2', attempt: 'a/2' },
			{ path: 'a/2/grades/old', attempt: 'a/2' },
			{ path: 'b/1.staging-x', attempt: 'b/1.staging-x' },
		];
		const kept = new Set(['a/1', 'a/1/grades/new']);

		expect(staleDirectories(entries, kept)).toStrictEqual([
			'a/1/grades/old',
			'a/1/judges/old',
			'a/2',
			'b/1.staging-x',
		]);
	});
});
