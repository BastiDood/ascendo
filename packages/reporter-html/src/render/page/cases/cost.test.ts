import type { FinishedRun } from '@ascendo/reporter';
import type { NonEmptyTuple } from 'type-fest';
import { expect, test } from 'vitest';

import { meanCostOf } from './cost.ts';

test('covers the same Runs as the mean score and every message of them', () => {
	expect.assertions(2);

	const blocked = run('blocked', [2]);
	expect(meanCostOf([blocked, blocked, blocked])).toBe(2);
	expect(meanCostOf([blocked, run('completed', [2, 4]), run('errored', [90])])).toBe(4);
});

// oxlint-disable-next-line slopstopper/prefer-class-over-factory -- a fixture of a plain contract
function run(status: FinishedRun['status'], [first, ...others]: NonEmptyTuple<number>) {
	return {
		case: 'yes',
		condition: 'baseline',
		attempt: 1,
		status,
		messages: [answer(first), ...others.map(cost => answer(cost))],
		score: 0,
		passed: false,
		graders: [],
		versions: { run: [], judge: [] },
		stale: false,
		observed: {},
	} satisfies FinishedRun;
}

function answer(costUsd: number) {
	return {
		case: 'ask',
		id: 'a1',
		checks: [],
		triggers: [],
		reused: false,
		session: { errors: [], costUsd },
		judgeSessions: [],
		pessimized: [],
		disclosed: [],
		directory: '',
	};
}
