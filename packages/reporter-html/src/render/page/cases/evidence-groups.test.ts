import { expect, test } from 'vitest';

import { attemptDetails, evidenceGroups, hasPluginGap } from './evidence-groups.ts';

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

const COMPARISON = {
	grader: 'files.ts',
	source: 'Suite',
	policy: 'maxEffectDrop',
	limit: { passes: 1, per: 4 },
	decision: 'unresolved',
	reason: 'uncertain',
} as const;

test('a missing reference stays in Grader details even when a Plugin Attempt has a gap', () => {
	expect.assertions(3);
	const runs = [{ attempt: 1, status: 'interrupted' }] as const;
	expect(hasPluginGap({ ...COMPARISON, reason: 'incomplete-baseline' }, runs, 1)).toBe(false);
	expect(hasPluginGap({ ...COMPARISON, reason: 'missing-pinned-baseline' }, runs, 1)).toBe(false);
	expect(hasPluginGap({ ...COMPARISON, reason: 'incomplete-plugin' }, [], void 0)).toBe(true);
});

test('only current Plugin gaps raise an uncertain comparison in the Case row', () => {
	expect.assertions(6);
	const grade = {
		id: COMPARISON.grader,
		kind: 'check',
		value: false,
		score: 0,
		weight: 1,
		reused: false,
		zeroOnFailure: false,
		rationale: 'File absent.',
	} as const;
	const run = { attempt: 1, status: 'errored', graders: [grade] } as const;
	expect(hasPluginGap(COMPARISON, [run], 1)).toBe(false);
	expect(
		hasPluginGap(COMPARISON, [{ ...run, graders: [{ ...grade, value: true, score: 1 }] }], 1),
	).toBe(true);
	const unavailable = {
		...run,
		status: 'completed',
		graders: [{ ...grade, value: null }],
	} as const;
	expect(hasPluginGap(COMPARISON, [unavailable], 1)).toBe(true);
	expect(hasPluginGap(COMPARISON, [unavailable], 0)).toBe(false);
	expect(hasPluginGap({ ...COMPARISON, policy: 'minPassRateChange' }, [unavailable], 0)).toBe(
		true,
	);
	expect(hasPluginGap(COMPARISON, [{ attempt: 1, status: 'interrupted' }], 0)).toBe(true);
});
