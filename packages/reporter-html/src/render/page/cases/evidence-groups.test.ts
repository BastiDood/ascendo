import { expect, test } from 'vitest';

import { attemptDetails, evidenceGroups } from './evidence-groups.ts';

test('each Plugin Attempt contributes to one Evidence pill even when Unavailable', () => {
	expect.assertions(1);
	const runs = [{ attempt: 7 }, { attempt: 4 }, { attempt: 9 }, { attempt: 2 }, { attempt: 6 }];
	expect(
		evidenceGroups({ misses: [4], incomplete: [7, 9], unavailable: [7] }, runs).toArray(),
	).toStrictEqual([
		{ kind: 'Pass', attempts: [{ attempt: 2 }, { attempt: 6 }] },
		{ kind: 'Fail', attempts: [{ attempt: 4 }] },
		{ kind: 'Unavailable', attempts: [{ attempt: 7 }] },
		{ kind: 'Incomplete', attempts: [{ attempt: 9 }] },
	]);
});

test('empty categories produce no Evidence pills', () => {
	expect.assertions(2);
	const evidence = { misses: [], incomplete: [], unavailable: [] };
	expect(evidenceGroups(evidence, []).toArray()).toStrictEqual([]);
	expect(evidenceGroups(evidence, [{ attempt: 1 }]).toArray()).toStrictEqual([
		{ kind: 'Pass', attempts: [{ attempt: 1 }] },
	]);
});

test('only identical checks with the same Run status share an explanation', () => {
	expect.assertions(4);
	const grade = {
		id: 'files.ts',
		kind: 'check',
		value: null,
		score: 0,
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
