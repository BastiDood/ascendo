import { expect, test } from 'vitest';

import { attemptDetails, evidenceGroups } from './evidence-groups.ts';

test('each Plugin Attempt contributes to one Evidence pill even when Unavailable', () => {
	expect.assertions(1);
	const pass = { attempt: 2, status: 'completed' } as const;
	const fail = { ...pass, attempt: 4 };
	const unavailable = { ...pass, attempt: 7 };
	const incomplete = { attempt: 9, status: 'errored' } as const;
	const interrupted = { attempt: 10, status: 'interrupted', reason: 'stopped' } as const;
	const runs = [unavailable, fail, incomplete, pass, interrupted];
	expect(
		evidenceGroups({ misses: [4], incomplete: [7, 9], unavailable: [7] }, runs).toArray(),
	).toStrictEqual([
		{ kind: 'Pass', attempts: [pass] },
		{ kind: 'Fail', attempts: [fail] },
		{ kind: 'Unavailable', attempts: [unavailable] },
		{ kind: 'Incomplete', attempts: [incomplete, interrupted] },
	]);
});

test('only identical checks with the same Run status share an explanation', () => {
	expect.assertions(4);
	const grade = {
		id: 'files.ts',
		kind: 'assertion',
		value: null,
		weight: 1,
		reused: false,
		zeroOnFailure: false,
		rationale: 'File absent.',
	} as const;
	const first = { attempt: 1, status: 'completed', graders: [grade] } as const;
	const second = { ...first, attempt: 2 };
	expect(attemptDetails(grade.id, [first, second])).toStrictEqual([
		{ attempts: [1, 2], status: 'completed', grade },
	]);
	expect(
		attemptDetails(grade.id, [first, { ...second, graders: [{ ...grade, value: false }] }]),
	).toHaveLength(2);
	expect(attemptDetails(grade.id, [first, { ...second, status: 'errored' }])).toHaveLength(2);
	expect(
		attemptDetails(grade.id, [
			first,
			{ ...second, graders: [{ ...grade, rationale: 'File unreadable.' }] },
		]),
	).toHaveLength(2);
});
