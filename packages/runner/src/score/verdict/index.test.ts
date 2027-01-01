import type { Role } from '@ascendo/reporter';
import { assert, describe, expect, test } from 'vitest';

import { judgeAgainstBaseline, judgeAgainstPin, judgeRoles, limitedRoles } from './index.ts';
import { judgedCases, type JudgedCase } from './readings.ts';

describe('the advisory at the Attempt limit', () => {
	test('counts independent Root Cases and required Baselines', () => {
		expect.assertions(4);
		const members = Array.from({ length: 8 }, (_, id) => ({
			...caseOf(String(id)),
			role: 'canary' as const,
			needsBaseline: false,
		}));
		const shared = members.map(({ id, role, needsBaseline }) => ({
			id,
			role,
			needsBaseline,
			root: 'shared',
		}));
		const required = members.slice(1).map(({ id, role, root }) => ({
			id,
			role,
			root,
			needsBaseline: true,
		}));
		expect(limitedRoles(members, 5)).toStrictEqual(new Set<Role>());
		expect(limitedRoles(members.slice(1), 5)).toStrictEqual(new Set(['canary']));
		expect(limitedRoles(shared, 5)).toStrictEqual(new Set(['canary']));
		expect(limitedRoles(required, 5)).toStrictEqual(new Set<Role>());
	});

	test('the final advisory follows actual Baseline coverage even after replacement', () => {
		expect.assertions(3);
		const paired = ['a', 'b'].map(id => ({
			id,
			root: id,
			role: 'canary' as const,
			subject: [1, 1, 1, 1],
			reference: [1, 1, 1, 1],
		}));
		const [caughtUp] = judgeRoles(paired, 3, 4);
		const skipped = paired.map(({ id, root, role, subject }) => ({
			id,
			root,
			role,
			subject,
			reference: [],
		}));
		const [alone] = judgeRoles(skipped, 3, 4);
		const [loss] = judgeRoles(
			[{ ...caseOf('a'), role: 'canary', subject: [1, 0, 1, 1], reference: [1, 1, 1, 1] }],
			3,
			4,
		);
		expect(caughtUp?.insufficientCases).toBeUndefined();
		expect(alone?.insufficientCases).toBe(true);
		expect(loss?.insufficientCases).toBe(true);
	});
});

describe('a Verdict against the Baseline', () => {
	// The evidence of n gains is 0.99 * (0.1 * 1.3^n + 0.2 * 1.6^n + 0.7 * 1.9^n) plus a rest below 0.02.
	test.for([
		[6, 'INCONCLUSIVE'],
		[7, 'IMPROVED'],
	] as const)('%i Targets that only pass with the Plugin are %s', ([count, verdict]) => {
		expect.assertions(1);
		expect(targetVerdict(cases(count, { subject: [1], reference: [0] }))).toBe(verdict);
	});

	test('a possible full score prevents a false regression', () => {
		expect.assertions(1);
		const members = Array.from({ length: 7 }, (_, index) => caseOf(String(index)));
		const runs = members.flatMap(
			({ id }) =>
				[
					{
						case: id,
						condition: 'plugin',
						attempt: 1,
						status: 'completed',
						score: 0,
						scoreUpper: 1,
					},
					{ case: id, condition: 'baseline', attempt: 1, status: 'completed', score: 1 },
				] as const,
		);
		expect(targetVerdict(judgedCases(members, runs))).toBe('INCONCLUSIVE');
	});

	test('an Unavailable prerequisite keeps the interval without a point estimate', () => {
		expect.assertions(2);
		const member = caseOf('follow');
		const plugin = {
			case: member.id,
			condition: 'plugin',
			status: 'completed',
			attempt: 1,
			score: 1,
		} as const;
		const baseline = { ...plugin, condition: 'baseline' } as const;
		const { measured } = targets(
			judgedCases(
				[member],
				[
					plugin,
					{
						case: member.id,
						condition: 'plugin',
						attempt: 2,
						status: 'interrupted',
						reason: 'prerequisite',
						prerequisite: {
							case: 'ask',
							id: 'reply',
							index: 0,
							checks: [
								{
									kind: 'assertion',
									rationale: '',
									id: 'gate',
									value: null,
									weight: 1,
									zeroOnFailure: false,
									reused: true,
								},
							],
						},
					},
					{ ...baseline, score: 0 },
					{ ...baseline, attempt: 2 },
				],
			),
		);
		expect(measured).toHaveProperty('interval');
		expect(measured).not.toHaveProperty('estimate');
	});

	test('a Target regresses on any proven loss', () => {
		expect.assertions(1);
		expect(targetVerdict(cases(7, { subject: [0], reference: [1] }))).toBe('REGRESSED');
	});

	// Without a loss, each Canary multiplies a stake of size s by 1 + s / 9.
	test.for([
		[36, 'INCONCLUSIVE'],
		[37, 'SUSTAINED'],
	] as const)('%i Canaries that pass need no Baseline and are %s', ([count, verdict]) => {
		expect.assertions(1);
		expect(canaryVerdict(cases(count, { subject: [1], reference: [] }))).toBe(verdict);
	});

	test('a Canary regresses only against a Baseline that ran', () => {
		expect.assertions(2);
		const lost = { subject: [0], reference: [] };
		expect(canaryVerdict(cases(10, lost))).toBe('INCONCLUSIVE');
		expect(canaryVerdict(cases(10, { ...lost, reference: [1] }))).toBe('REGRESSED');
	});

	test('a proven loss below the margin is a regression that says so', () => {
		expect.assertions(1);
		expect(canaries(cases(120, { subject: [0.95], reference: [1] }))).toMatchObject({
			verdict: 'REGRESSED',
			withinMargin: true,
		});
	});

	test('cases that share replies count as one result', () => {
		expect.assertions(1);
		const shared = cases(7, { root: 'refund', subject: [1], reference: [0] });
		expect(targetVerdict(shared)).toBe('INCONCLUSIVE');
	});

	test('a Conversation with fewer Cases weighs less', () => {
		expect.assertions(2);
		const alone = cases(7, { subject: [1], reference: [0] });
		const larger = cases(3, { root: 'refund', subject: [0], reference: [0] });
		expect(targetVerdict(alone)).toBe('IMPROVED');
		expect(targetVerdict([...alone, ...larger])).toBe('INCONCLUSIVE');
	});

	test('one long Conversation leaves the single Cases most of their evidence', () => {
		expect.assertions(1);
		const subject = [1, 1, 1, 1];
		const single = cases(40, { subject, reference: [] });
		const long = cases(6, { root: 'refund', subject, reference: [] });
		// With the size of the long one as the base of all others, five Attempts prove nothing.
		expect(canaries([...single, ...long])).toMatchObject({ verdict: 'SUSTAINED', attempts: 4 });
	});

	test('a small steady gain beside a long Conversation is proven at last', () => {
		expect.assertions(1);
		const gained = {
			subject: Array.from({ length: 9 }, () => 0.05),
			reference: Array.from({ length: 9 }, () => 0),
		};
		const single = cases(40, gained);
		const long = cases(6, { root: 'refund', ...gained });
		expect(targets([...single, ...long])).toMatchObject({ verdict: 'IMPROVED', attempts: 9 });
	});

	test('a longer Conversation weighs more in a regression too', () => {
		expect.assertions(1);
		const lost = { subject: [0, 0], reference: [1, 1] };
		const members = [...cases(6, lost), ...cases(3, { root: 'refund', ...lost })];
		// Seven Conversations of one size need a single Attempt.
		expect(targets(members)).toMatchObject({ verdict: 'REGRESSED', attempts: 2 });
	});

	test('the Cases of the only Conversation count as one result of an Attempt', () => {
		expect.assertions(1);
		const gained = { subject: [1, 1, 1, 1, 1, 1, 1], reference: [0, 0, 0, 0, 0, 0, 0] };
		expect(targets(cases(3, { root: 'refund', ...gained }))).toMatchObject({
			verdict: 'IMPROVED',
			attempts: 7,
		});
	});

	test('a late Baseline cannot erase the Attempt that triggered it', () => {
		expect.assertions(3);
		const perfect = cases(12, { subject: [1, 1, 1], reference: [] });
		expect(canaryVerdict(perfect)).toBe('INCONCLUSIVE');
		// The Baselines alone would make the first three Attempts look decisive.
		const backfilled = cases(12, { subject: [1, 1, 1, 0], reference: [1, 1, 1, 1] });
		backfilled[0] = { ...caseOf('0'), subject: [1, 1, 1, 0], reference: [1, 1, 0.5, 1] };
		expect(canaries(backfilled)).toMatchObject({
			verdict: 'REGRESSED',
			attempts: 4,
			measured: { subjectMean: 0.75 },
		});
		backfilled[1] = {
			...caseOf('1'),
			subject: [1, 1, 1],
			reference: [1, 1, 1, 1],
			interrupted: true,
		};
		expect(canaries(backfilled)).toMatchObject({
			verdict: 'INCONCLUSIVE',
			attempts: 3,
			interrupted: true,
		});
	});

	test('the `estimate` weighs Canaries equally when their Baseline counts differ', () => {
		expect.assertions(1);
		const subject = [1, 1, 1];
		const result = canaries([
			{ ...caseOf('optional'), role: 'canary', subject, reference: [0, 1] },
			{ ...caseOf('required'), role: 'canary', subject, reference: [1, 1, 0.25] },
		]);
		// The two Canaries gained 0.5 and 0.25.
		expect(result).toMatchObject({
			attempts: 3,
			measured: { subjectMean: 1, referenceMean: 0.625, estimate: 0.375 },
		});
	});

	test('an Attempt counts only when every Case of the Role ran it', () => {
		expect.assertions(1);
		const others = cases(6, { subject: [0, 1], reference: [0, 0] });
		const short = { ...caseOf('short'), subject: [0], reference: [0, 0] };
		const { attempts, verdict } = targets([...others, short]);
		expect([attempts, verdict]).toStrictEqual([1, 'INCONCLUSIVE']);
	});
});

describe('blocked Runs', () => {
	test('a Canary without a reply holds back SUSTAINED until an Attempt reaches it', () => {
		expect.assertions(2);
		const passing = cases(60, { subject: [1, 1], reference: [] });
		const blocked = { ...caseOf('late'), subject: [null, 1], reference: [] };
		expect(canaryVerdict([...passing, { ...blocked, subject: [null, null] }])).toBe(
			'INCONCLUSIVE',
		);
		expect(canaries([...passing, blocked])).toMatchObject({
			verdict: 'SUSTAINED',
			attempts: 2,
			// The Blocked Run tells nothing about the Canary.
			measured: { subjectMean: 1 },
		});
	});

	test('a Blocked Baseline of a Canary never proves a regression', () => {
		expect.assertions(1);
		const { verdict } = canaries(cases(20, { subject: [0], reference: [null] }));
		expect(verdict).toBe('INCONCLUSIVE');
	});
});

describe('the interval', () => {
	test.for([
		[36, -0.1023],
		[37, -0.0998],
	] as const)('%i passing Canaries put the lower bound near %f', ([count, lower]) => {
		expect.assertions(1);
		const { measured } = canaries(cases(count, { subject: [1], reference: [1] }));
		expect(measured?.interval.lower).toBeCloseTo(lower, 3);
	});

	test('weighs a longer Conversation as the Verdict does', () => {
		expect.assertions(2);
		const reference = [0, 0];
		const { measured } = targets([
			...cases(20, { subject: [0.5, 0.5], reference }),
			...cases(6, { root: 'refund', subject: reference, reference }),
		]);
		assert(typeof measured !== 'undefined');
		const {
			interval: { lower, upper },
		} = measured;
		expect(lower).toBeCloseTo(0.0411, 3);
		expect(upper).toBeCloseTo(0.5963, 3);
	});

	test('a perfect Plugin without a Baseline has an upper bound of one and no estimate', () => {
		expect.assertions(2);
		const { measured } = canaries(cases(40, { subject: [1], reference: [] }));
		expect(measured?.interval.upper).toBe(1);
		expect(measured).not.toHaveProperty('estimate');
	});
});

describe('a Verdict against the Pin', () => {
	test('reads every Attempt and needs a loss beyond the margin to regress', () => {
		expect.assertions(4);
		expect(pinned({ subject: [1, 1, 1], reference: [0.5, 0.5, 0.5] })).toBe('IMPROVED');
		expect(pinned({ subject: [1, 1, 1], reference: [1, 1, 1] })).toBe('SUSTAINED');
		expect(pinned({ subject: [0.92, 0.92, 0.92], reference: [1, 1, 1] })).not.toBe('REGRESSED');
		expect(pinned({ subject: [0, 0, 0], reference: [1, 1, 1] })).toBe('REGRESSED');
	});
});

test('a broken long Conversation weighs as much against the Pin as its Cases', () => {
	expect.assertions(1);
	const reference = [1, 1, 1, 1, 1];
	const { verdict } = judgeAgainstPin('canary', [
		...cases(40, { subject: reference, reference }),
		...cases(6, { root: 'refund', subject: [0, 0, 0, 0, 0], reference }),
	]);
	// The mean loss over the Cases is 0.13. Over the Conversations, it is only 0.02.
	expect(verdict).toBe('INCONCLUSIVE');
});

test('a Canary that no new Attempt reached holds back SUSTAINED against the Pin', () => {
	expect.assertions(2);
	const passing = cases(60, { subject: [1], reference: [1] });
	const { verdict } = judgeAgainstPin('canary', passing);
	expect(verdict).toBe('SUSTAINED');
	const blocked = { ...caseOf('late'), subject: [null], reference: [1] };
	const { verdict: held } = judgeAgainstPin('canary', [...passing, blocked]);
	expect(held).toBe('INCONCLUSIVE');
});

test('judges the Targets before the Canaries and skips a Role without a Case', () => {
	expect.assertions(2);
	const canary = { ...caseOf('c'), role: 'canary', subject: [1], reference: [] } as const;
	const target = { ...caseOf('t'), subject: [1], reference: [0] };
	expect(rolesOf([canary, target])).toStrictEqual([
		['target', 'superiority'],
		['canary', 'non-inferiority'],
	]);
	expect(rolesOf([target])).toStrictEqual([['target', 'superiority']]);
});

function rolesOf(members: readonly JudgedCase[]) {
	return judgeRoles(members, 1, 5).map(({ role, test }) => [role, test]);
}

function pinned(readings: Pick<JudgedCase, 'subject' | 'reference'>) {
	const { verdict } = judgeAgainstPin('target', cases(40, readings));
	return verdict;
}

function targetVerdict(members: readonly JudgedCase[]) {
	const { verdict } = targets(members);
	return verdict;
}

function canaryVerdict(members: readonly JudgedCase[]) {
	const { verdict } = canaries(members);
	return verdict;
}

function targets(members: readonly JudgedCase[]) {
	return judgeAgainstBaseline('target', members, 1);
}

function canaries(members: readonly JudgedCase[]) {
	return judgeAgainstBaseline('canary', members, 1);
}

interface CaseReadings extends Pick<JudgedCase, 'subject' | 'reference'> {
	/** The Root Case of all of them. Each Case is one by default. */
	readonly root?: string;
}

function cases(count: number, { root, ...readings }: CaseReadings) {
	return Array.from({ length: count }, (_, index): JudgedCase => {
		const own = caseOf(String(index));
		return { ...own, ...readings, root: root ?? own.root };
	});
}

function caseOf(id: string) {
	return { id, root: id, role: 'target' as const };
}
