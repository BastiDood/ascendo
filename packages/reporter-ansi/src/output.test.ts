import type { FinishedRun } from '@ascendo/reporter';
import { describe, expect, test } from 'vitest';

import { formatAttempts, waveLines } from './output.ts';
import { progressLine } from './progress.ts';

const SIZING = { firstWave: 3, maxRuns: 10, target: 0.1 };

describe(waveLines, () => {
	test('separates precision from guidance and omits the stop code', () => {
		expect.assertions(1);
		expect(
			waveLines(
				{ mode: 'full', sizing: SIZING, power: 0.8 },
				{
					waves: { runs: 10, reason: 'needs-cases' },
					detectable: 0.232,
				},
			),
		).toStrictEqual([
			'Estimated Detectable Effect 23.2% \u00B7 Target 10% at 80% power',
			'10 runs per case \u00B7 Add cases with independent starts to reach the target.',
		]);
	});

	test('distinguishes the Wave target from the detectable effect for shared starts', () => {
		expect.assertions(1);

		expect(
			waveLines(
				{ mode: 'full', sizing: { ...SIZING, maxRuns: 5 }, power: 0.8 },
				{
					waves: { runs: 5, reason: 'needs-cases' },
					detectable: 0.06,
					recordings: { cases: 240, roots: 120, largest: 2 },
				},
			),
		).toStrictEqual([
			'Estimated Detectable Effect 6%',
			'Wave Target 10% at 80% power \u00B7 Planning also checks the spread across individual cases.',
			'5 runs per case \u00B7 Add cases with independent starts to reach the target.',
		]);
	});

	test('distinguishes the first Wave from an exhausted full budget', () => {
		expect.assertions(2);
		const stop = { waves: { runs: 3, reason: 'max-runs', needed: 7 } } as const;
		expect(waveLines({ mode: 'lite', sizing: SIZING, power: 0.8 }, stop).at(-1)).toContain(
			'`asc run full`',
		);
		expect(waveLines({ mode: 'full', sizing: SIZING, power: 0.8 }, stop).at(-1)).toContain(
			'`maxRuns` to about 7',
		);
	});
});

describe('attempt labels', () => {
	test('collapses consecutive attempts into ranges', () => {
		expect.assertions(1);

		expect(formatAttempts([1, 2, 3, 5, 7, 8])).toBe('#1-3 #5 #7-8');
	});
});

test('progress preserves a Run score alongside an unavailable grade and a Version Mismatch', () => {
	expect.assertions(1);
	const run: FinishedRun = {
		case: 'check-invoice',
		condition: 'plugin',
		attempt: 2,
		status: 'completed',
		score: 0.5,
		passed: false,
		graders: [
			{
				kind: 'check',
				id: 'received',
				weight: 1,
				score: 1,
				zeroOnFailure: false,
				reused: true,
				value: true,
			},
			{
				kind: 'check',
				id: 'total',
				weight: 1,
				score: 0,
				zeroOnFailure: false,
				reused: false,
				value: null,
				rationale: 'The invoice was unavailable.',
			},
		],
		triggers: [],
		reused: true,
		versions: { run: ['1.2.0'], judge: [] },
		stale: true,
		session: { errors: [] },
		observed: { whole: [], excerpts: {} },
		pessimized: [],
		disclosed: [],
		judgeSessions: [],
		directory: 'attempt',
	};
	expect(
		progressLine(run, { finished: 2, total: 3, harness: 'example' }, (_, text) => text),
	).toBe(
		'[2/3] `example` `check-invoice` Plugin #2: Failed 50%, 1 Unavailable, Reused Session and 1 of 2 Grades, Version Mismatch',
	);
});
