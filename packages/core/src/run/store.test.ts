import { describe, expect, test } from 'vitest';

import { retainedOf, staleDirectories } from './store.ts';

describe(retainedOf, () => {
	test('keeps the attempts up to maxRuns of a used session key, with only the grades that the invocation used', () => {
		expect.assertions(1);

		// Attempts 1 and 2 of `a` ran with the grade key `new`. Attempt 3 holds a session from an
		// earlier invocation, graded once with `new` and once with an older grade key `old`.
		const entries = [
			'turns/t',
			'sessions/a',
			'sessions/a/1',
			'sessions/a/1/grades/new',
			'sessions/a/2',
			'sessions/a/2/grades/new',
			'sessions/a/3',
			'sessions/a/3/grades/new',
			'sessions/a/3/grades/old',
			'sessions/a/5',
			'sessions/a/3.staging-x',
			'sessions/b',
			'sessions/b/1',
		];
		const kept = new Set([
			'turns/t',
			'sessions/a/1',
			'sessions/a/1/grades/new',
			'sessions/a/2',
			'sessions/a/2/grades/new',
		]);

		expect(staleDirectories(entries, retainedOf(kept, 4))).toStrictEqual([
			'sessions/a/3/grades/old',
			'sessions/a/5',
			'sessions/a/3.staging-x',
			'sessions/b',
		]);
	});
});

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
