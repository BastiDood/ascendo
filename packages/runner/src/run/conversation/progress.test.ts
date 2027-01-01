import type { InterruptedRun } from '@ascendo/reporter';
import { expect, test } from 'vitest';

import { RunProgress } from './progress.ts';

test('an Attempt that replaces a finished one raises the plan', () => {
	expect.assertions(4);
	const planned: number[] = [];
	const finished: number[] = [];
	{
		using progress = progressOf({ runs: 3, before: 0 }, { planned, finished });
		progress.require(3);
		expect(planned).toStrictEqual([]);

		for (const attempt of [1, 2, 3]) progress.finish(interrupted(attempt));
		// A new Session ruled out one of them.
		progress.require(1);
		expect(planned).toStrictEqual([1]);
		progress.finish(interrupted(3));
	}
	expect(planned).toStrictEqual([1]);
	expect(finished).toStrictEqual([1, 2, 3, 3]);
});

test('disposal ends the Runs that a stop cut off', () => {
	expect.assertions(1);
	const finished: number[] = [];
	{
		using progress = progressOf({ runs: 5, before: 3 }, { planned: [], finished });
		progress.finish(interrupted(4));
	}
	expect(finished).toStrictEqual([4, 5]);
});

interface Events {
	readonly planned: number[];
	readonly finished: number[];
}

function progressOf(
	budget: { readonly runs: number; readonly before: number },
	{ planned, finished }: Events,
) {
	return new RunProgress(
		budget,
		{
			onPlanned(count) {
				planned.push(count);
			},
			onFinished({ attempt }) {
				finished.push(attempt);
			},
		},
		interrupted,
	);
}

function interrupted(attempt: number) {
	return {
		case: 'refund',
		condition: 'plugin',
		attempt,
		status: 'interrupted',
		reason: 'stopped',
	} satisfies InterruptedRun;
}
