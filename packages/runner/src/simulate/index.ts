import { isCounted } from '@ascendo/reporter';

import { CONDITIONS, type Condition } from '#run/condition.ts';
import type { Role } from '#run/role.ts';
import {
	hypothesisOf,
	judgeRole,
	countedCases,
	NON_REGRESSION,
	tallyOf,
	waveStopOf,
	type JudgedCase,
	type RoleVerdict,
	type SizedRun,
	type Tally,
} from '#run/score/index.ts';
import { DEFAULT_MAX_RUNS } from '#run/wave.ts';

import { runWaves } from './waves.ts';

export interface Draw extends Pick<SizedRun, 'status' | 'score'> {
	readonly reused?: boolean;
	readonly triggered?: boolean;
}

interface Trial<Case> {
	readonly role: Role;
	/** What the draws read of each Case. */
	readonly cases: readonly Case[];
	/** Use the same pinned Plugin tally for every Case in this synthetic Suite. */
	readonly pin?: Tally;
	/** The Attempt indexes start at zero. */
	readonly draw: (subject: Case, condition: Condition, attempt: number) => Draw;
}

interface SampledCase<Case> extends Record<Condition, number[]> {
	readonly subject: Case;
}

interface Sample<Case> {
	readonly scores: SampledCase<Case>[];
	paid: number;
	counted: number;
	triggered?: number;
}

export type Outcome = ReturnType<typeof runTrial>;

/** Plan once against the Baseline Condition. Judge against the Pin when there is one. */
export function runTrial<Case>({ role, cases, pin, draw }: Trial<Case>) {
	const sample: Sample<Case> = {
		scores: cases.map(subject => ({ subject, baseline: [], plugin: [] })),
		paid: 0,
		counted: 0,
	};

	const { runs, final } = runWaves((from, to) => drawWave(draw, from, to, sample));
	const { scores, ...counts } = sample;
	const judged = scores.map(
		({ baseline, plugin }, index) =>
			({
				id: String(index),
				role,
				subject: tallyOf(plugin),
				reference: pin ?? tallyOf(baseline),
			}) satisfies JudgedCase,
	);

	const { verdict, evidence } = judgeRole(
		role,
		typeof pin === 'undefined' ? hypothesisOf(role) : NON_REGRESSION,
		judged,
	);

	// A Pin changes the reference for the Verdict. The Waves always compare against Baseline.
	const budget = { runs, maxRuns: DEFAULT_MAX_RUNS };
	const { reason } =
		typeof pin === 'undefined'
			? waveStopOf(final, budget, evidence)
			: waveStopOf(final, budget);

	return { verdict, reason, finished: cases.length * CONDITIONS.length * runs, runs, ...counts };
}

/** Append only the new Attempts. The planner counts Cases with counted Runs on both sides. */
function drawWave<Case>(draw: Trial<Case>['draw'], from: number, to: number, sample: Sample<Case>) {
	for (const { subject, ...scores } of sample.scores) {
		for (const condition of CONDITIONS) {
			for (let attempt = from; attempt < to; ++attempt) {
				const { score, status, reused, triggered } = draw(subject, condition, attempt);
				if (reused !== true) ++sample.paid;
				if (typeof triggered !== 'undefined') {
					sample.triggered ??= 0;
					if (triggered && status === 'completed') ++sample.triggered;
				}
				if (!isCounted(status)) continue;
				++sample.counted;
				scores[condition].push(score);
			}
		}
	}

	return countedCases(sample.scores);
}

export type Random = () => number;

export interface Scenario {
	readonly name: string;
	readonly deterministic?: true;
	/** The false Verdict whose rate the calibration check bounds. Omit it for diagnostic scenarios. */
	readonly falseVerdict?: RoleVerdict['verdict'];
	readonly sample: (random: Random) => Readonly<Record<string, Outcome>>;
}
