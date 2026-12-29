import type { FinishedRun, GraderOutcome } from '@ascendo/reporter';
import { describe, expect, test } from 'vitest';

import { caseMark, stepOf, worstOf } from './steps.ts';

const PASSED = { checks: [checkOf(1)] };
const FAILED = { checks: [checkOf(0)] };

describe(stepOf, () => {
	test('a line ends where its Attempt ended', () => {
		expect.assertions(2);
		const runs = [
			run(1, 'completed', PASSED, {}),
			run(2, 'blocked', FAILED),
			{ case: 'yes', condition: 'plugin', attempt: 3, status: 'interrupted' } as const,
		];
		const { stops: first } = stepOf(runs, 0);
		expect(first).toStrictEqual([
			{ attempt: 1, mark: 'passed' },
			{ attempt: 2, mark: 'failed' },
			{ attempt: 3, mark: 'interrupted' },
		]);
		const longer = [run(1, 'completed', {}, {}, {}), ...runs.slice(1)];
		const { stops: second } = stepOf(longer, 1);
		expect(second).toStrictEqual([
			{ attempt: 1, mark: 'answered' },
			{ attempt: 2 },
			{ attempt: 3 },
		]);
	});

	test('one reason covers every Attempt that shares it', () => {
		expect.assertions(1);
		const runs = [
			run(1, 'blocked', FAILED),
			run(2, 'completed', PASSED, {}),
			run(3, 'blocked', FAILED),
		];
		const { checks } = stepOf(runs, 0);
		expect(checks).toStrictEqual([
			{ id: 'order.ts', failures: [{ attempts: [1, 3], text: 'It names no order.' }] },
		]);
	});

	test('counts an Attempt once however often a Trigger fired', () => {
		expect.assertions(1);
		const skill = { plugin: 'shop', kind: 'skill', name: 'refunds' } as const;
		const runs = [
			run(1, 'completed', { triggers: [skill, skill] }, {}),
			run(2, 'completed', {}, {}),
		];
		const { triggers } = stepOf(runs, 0);
		expect(triggers).toMatchObject([{ kind: 'skill', fired: 1, runs: 2 }]);
	});
});

test('the final square summarizes the Case independently of earlier passing checks', () => {
	expect.assertions(6);
	const passed = {
		...run(1, 'completed', PASSED, {}),
		status: 'completed' as const,
		passed: true,
		score: 1,
	};
	expect(caseMark([passed])).toBe('passed');
	expect(caseMark([passed, run(2, 'completed', PASSED, {})])).toBe('failed');
	expect(caseMark([passed, run(2, 'blocked', FAILED)])).toBe('failed');
	expect(caseMark([passed, run(2, 'errored', {})])).toBe('errored');
	expect(
		caseMark([{ case: 'yes', condition: 'plugin', attempt: 1, status: 'interrupted' }]),
	).toBe('interrupted');
	expect(caseMark([])).toBeUndefined();
});

test('a failure stands for every other mark of a message', () => {
	expect.assertions(3);
	expect(
		worstOf([
			{ attempt: 1, mark: 'passed' },
			{ attempt: 2, mark: 'failed' },
		]),
	).toBe('failed');
	expect(
		worstOf([
			{ attempt: 1, mark: 'interrupted' },
			{ attempt: 2, mark: 'passed' },
		]),
	).toBe('passed');
	expect(worstOf([{ attempt: 1 }])).toBeUndefined();
});

type Reply = Partial<Pick<FinishedRun['messages'][number], 'checks' | 'triggers'>>;

function run(
	attempt: number,
	status: FinishedRun['status'],
	first: Reply,
	...others: Reply[]
): FinishedRun {
	return {
		case: 'yes',
		condition: 'plugin',
		attempt,
		status,
		messages: [answer(first), ...others.map(reply => answer(reply))],
		versions: { run: ['1.0.0'], judge: [] },
		stale: false,
		score: 0,
		passed: false,
		graders: [],
		observed: {},
	};
}

function answer({ checks = [], triggers = [] }: Reply): FinishedRun['messages'][number] {
	return {
		case: 'ask',
		id: 'session',
		reused: false,
		checks,
		triggers,
		session: { errors: [] },
		judgeSessions: [],
		pessimized: [],
		disclosed: [],
		directory: 'session',
	};
}

function checkOf(score: number) {
	return {
		kind: 'check',
		id: 'order.ts',
		value: score,
		score,
		rationale: 'It names no order.',
		reused: false,
		weight: 1,
		zeroOnFailure: false,
	} satisfies GraderOutcome;
}
