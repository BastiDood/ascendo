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

interface Trial {
	readonly role: Role;
	readonly cases: number;
	/** Use the same pinned Plugin tally for every Case in this synthetic Suite. */
	readonly pin?: Tally;
	/** The Case and Attempt indexes start at zero. */
	readonly draw: (index: number, condition: Condition, attempt: number) => Draw;
}

interface Sample {
	readonly scores: Record<Condition, number[]>[];
	paid: number;
	counted: number;
	triggered?: number;
}

export type Outcome = ReturnType<typeof runTrial>;

/** Plan once against the Baseline Condition. Judge against the Pin when there is one. */
export function runTrial({ role, cases, pin, draw }: Trial) {
	const sample: Sample = {
		scores: Array.from({ length: cases }, () => ({ baseline: [], plugin: [] })),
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

	return { verdict, reason, finished: cases * CONDITIONS.length * runs, runs, ...counts };
}

/** Append only the new Attempts. The planner counts Cases with counted Runs on both sides. */
function drawWave(draw: Trial['draw'], from: number, to: number, sample: Sample) {
	for (const [index, scores] of sample.scores.entries()) {
		for (const condition of CONDITIONS) {
			for (let attempt = from; attempt < to; ++attempt) {
				const { score, status, reused, triggered } = draw(index, condition, attempt);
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
