import type { FinishedRun } from '@ascendo/reporter';
import type { NonEmptyTuple } from 'type-fest';
import { expect, test } from 'vitest';

import { meansOf } from './means.ts';

test('averages whole Attempts including Blocked Runs and excluding errors', () => {
	expect.assertions(1);
	const blocked = run('blocked', [{ costUsd: 2, durationMs: 750, turns: 1 }]);
	const completed = run('completed', [
		{ costUsd: 2, durationMs: 1000, turns: 2 },
		{ costUsd: 4.007, durationMs: 1250, turns: 2 },
	]);
	expect(
		meansOf([blocked, completed, run('errored', [{ costUsd: 90, durationMs: 99, turns: 99 }])]),
	).toStrictEqual({ Cost: 4, Duration: 1.5, Tokens: null, Turns: 2.5 });
});

test('keeps measured zeroes and omits incomplete totals independently', () => {
	expect.assertions(1);
	expect(
		meansOf([
			run('completed', [{ durationMs: 1000, costUsd: 1, turns: 1 }, { durationMs: 500 }]),
			run('completed', [{ durationMs: 0, turns: 0 }]),
		]),
	).toStrictEqual({ Cost: null, Duration: 0.75, Tokens: null, Turns: 0 });
});

test('sums every model and message before averaging Attempts with complete token counts', () => {
	expect.assertions(1);
	const model = {
		inputTokens: 10,
		outputTokens: 4,
		cacheReadInputTokens: 3,
		cacheCreationInputTokens: 2,
	};
	const single = { usage: { model } };
	const multi = { usage: { model, other: { ...model, inputTokens: 20 } } };
	const { Tokens } = meansOf([
		run('completed', [single, multi]),
		run('blocked', [single]),
		run('completed', [multi, {}]),
	]);
	expect(Tokens).toStrictEqual({
		total: 43,
		categories: {
			inputTokens: 25,
			outputTokens: 8,
			cacheReadInputTokens: 6,
			cacheCreationInputTokens: 4,
		},
	});
});

type Usage = Pick<
	FinishedRun['messages'][number]['session'],
	'costUsd' | 'durationMs' | 'turns' | 'usage'
>;

// oxlint-disable-next-line slopstopper/prefer-class-over-factory -- a fixture of a plain contract
function run(status: FinishedRun['status'], [first, ...others]: NonEmptyTuple<Usage>) {
	return {
		case: 'yes',
		condition: 'baseline',
		attempt: 1,
		status,
		messages: [answer(first), ...others.map(usage => answer(usage))],
		score: 0,
		passed: false,
		graders: [],
		versions: { run: [], judge: [] },
		stale: false,
		observed: {},
	} satisfies FinishedRun;
}

function answer(usage: Usage) {
	return {
		case: 'ask',
		id: 'a1',
		checks: [],
		triggers: [],
		reused: false,
		session: { errors: [], ...usage },
		judgeSessions: [],
		pessimized: [],
		disclosed: [],
		directory: '',
	};
}
