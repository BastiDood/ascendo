import type { FinishedRun, GraderOutcome } from '@ascendo/reporter';
import { describe, expect, test } from 'vitest';

import { caseCells, stepOf, worstOf } from './steps.ts';

const PASSED = { checks: [checkOf(1)] };
const FAILED = { checks: [checkOf(0)] };

describe(stepOf, () => {
	test('a line ends where its Attempt ended', () => {
		expect.assertions(2);
		const runs = [
			run(1, 'completed', PASSED, {}),
			run(2, 'blocked', FAILED),
			{
				case: 'yes',
				condition: 'plugin',
				attempt: 3,
				status: 'interrupted',
				reason: 'stopped',
			} as const,
			{
				case: 'yes',
				condition: 'plugin',
				attempt: 4,
				status: 'interrupted',
				reason: 'prerequisite',
				prerequisite: {
					case: 'confirm',
					index: 0,
					id: 'session',
					checks: [{ ...checkOf(0), value: null }],
				},
			} as const,
		];
		const { stops: first } = stepOf(runs, 0);
		expect(first).toStrictEqual([
			{ attempt: 1, mark: 'passed' },
			{ attempt: 2, mark: 'failed' },
			{ attempt: 3, mark: 'interrupted' },
			{ attempt: 4, mark: 'unavailable' },
		]);
		const longer = [run(1, 'completed', {}, {}, {}), ...runs.slice(1)];
		const { stops: second } = stepOf(longer, 1);
		expect(second).toStrictEqual([
			{ attempt: 1, mark: 'answered' },
			{ attempt: 2 },
			{ attempt: 3 },
			{ attempt: 4 },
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
			{
				id: 'order.ts',
				unavailable: [],
				failures: [{ attempts: [1, 3], text: 'It names no order.' }],
			},
		]);
	});

	test('a failed Judge keeps an Unavailable Vote distinct from a failed Vote', () => {
		expect.assertions(1);
		const judge = {
			kind: 'judge',
			id: 'order.md',
			reused: false,
			weight: 1,
			zeroOnFailure: false,
			votes: [
				{ value: false, rationale: 'An item is missing.' },
				{ value: null, rationale: 'The receipt is absent.' },
			],
		} satisfies GraderOutcome;
		const { checks } = stepOf([run(1, 'blocked', { checks: [judge] })], 0);
		expect(checks[0]?.failures).toMatchObject([
			{ attempts: [1], text: { votes: judge.votes } },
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

function checkOf(score: number) {
	return {
		kind: 'metric',
		id: 'order.ts',
		value: score,
		rationale: 'It names no order.',
		reused: false,
		weight: 1,
		zeroOnFailure: false,
	} satisfies GraderOutcome;
}

describe(caseCells, () => {
	const passed = { ...run(1, 'completed', PASSED, {}), score: 1 };
	const partial = { ...run(2, 'completed', PASSED, {}), score: 0.6 };
	const blocked = run(3, 'blocked', FAILED);

	test('no final cell appears when no Attempt reached the Case', () => {
		expect.assertions(2);
		const { preview: empty } = caseCells([], 1);
		const { preview } = caseCells(
			[
				blocked,
				run(2, 'errored', {}),
				{
					case: 'yes',
					condition: 'plugin',
					attempt: 1,
					status: 'interrupted',
					reason: 'stopped',
				},
			],
			1,
		);
		expect(empty).toBeUndefined();
		expect(preview).toBeUndefined();
	});

	test('the final square uses the lowest score among Attempts that reached the Case', () => {
		expect.assertions(5);
		const { preview: reached } = caseCells([passed, blocked], 1);
		expect(reached).toBe(passed);
		const { cells, preview } = caseCells([passed, blocked, partial], 1);
		expect(cells[1]).toBeUndefined();
		expect(cells[2]).toBe(partial);
		expect(preview).toBe(partial);
		const failed = run(3, 'completed', PASSED, {});
		const { preview: zero } = caseCells([partial, failed, passed], 1);
		expect(zero).toBe(failed);
	});

	test('a Session error appears only at the message that errored', () => {
		expect.assertions(3);
		const errored = run(3, 'errored', PASSED, {});
		const { preview: early } = caseCells([passed, run(2, 'errored', {})], 1);
		const { preview: final } = caseCells([passed, errored], 1);
		const { preview: scored } = caseCells([partial, errored], 1);
		expect(early).toBe(passed);
		expect(final).toBe(errored);
		expect(scored).toBe(partial);
	});
});

function run<Status extends FinishedRun['status']>(
	attempt: number,
	status: Status,
	first: Reply,
	...others: Reply[]
) {
	return {
		case: 'yes',
		condition: 'plugin',
		attempt,
		status,
		messages: [answer(first), ...others.map(reply => answer(reply))],
		versions: { run: ['1.0.0'], judge: [] },
		stale: false,
		score: 0,
		graders: [],
		observed: {},
	} as const;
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
