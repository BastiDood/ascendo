import { describe, expect, test } from 'vitest';

import { staleDirectories } from './store.ts';

describe(staleDirectories, () => {
	test('drops unused attempts whole and unused steps of used attempts', () => {
		expect.assertions(1);

		const entries = [
			{ path: 'a/1', owner: 'a/1' },
			{ path: 'a/1/grades/new', owner: 'a/1' },
			{ path: 'a/1/grades/old', owner: 'a/1' },
			{ path: 'a/1/judges/old', owner: 'a/1' },
			{ path: 'a/2', owner: 'a/2' },
			{ path: 'a/2/grades/old', owner: 'a/2' },
			{ path: 'b/1.staging-x', owner: 'b/1.staging-x' },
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
