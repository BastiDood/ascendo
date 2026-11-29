import { describe, expect, test } from 'vitest';

import { staleDirectories } from './store.ts';

describe(staleDirectories, () => {
	test('drops unused entries whole, unused steps of used attempts, and keys left empty', () => {
		expect.assertions(1);

		const entries = [
			'turns/t',
			'turns/u',
			'sessions/a',
			'sessions/a/1',
			'sessions/a/1/grades/new',
			'sessions/a/1/grades/old',
			'sessions/a/1/judges/old',
			'sessions/a/2',
			'sessions/a/2/grades/old',
			'sessions/a/1.staging-x',
			'sessions/b',
			'sessions/b/1',
		];
		const kept = new Set(['turns/t', 'sessions/a/1', 'sessions/a/1/grades/new']);

		expect(staleDirectories(entries, kept)).toStrictEqual([
			'turns/u',
			'sessions/a/1/grades/old',
			'sessions/a/1/judges',
			'sessions/a/2',
			'sessions/a/1.staging-x',
			'sessions/b',
		]);
	});
});
