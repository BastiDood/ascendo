import { CONDITIONS, type Condition } from '#run/condition.ts';
import type { PlannedTurn } from '#run/plan/index.ts';
import type { Role } from '#run/role.ts';
import {
	hypothesisOf,
	judgeRole,
	countedCases,
	NON_REGRESSION,
	plannedRuns,
	tallyOf,
	waveStopOf,
	type JudgedCase,
	type RoleVerdict,
	type SizedRun,
	type Tally,
} from '#run/score/index.ts';
import { DEFAULT_MAX_RUNS, FIRST_WAVE } from '#run/wave.ts';

export interface Draw extends Pick<SizedRun, 'status' | 'score'> {
	readonly reused?: boolean;
	readonly triggered?: boolean;
}

interface Trial {
	readonly role: Role;
	readonly cases: number;
	/** Use the same pinned Plugin tally for every Case in this synthetic Suite. */
	readonly pin?: Tally;
	readonly roots?: ReadonlyMap<string, PlannedTurn> | undefined;
	/** The Case and Attempt indexes start at zero. */
	readonly draw: (index: number, condition: Condition, attempt: number) => Draw;
}

interface Scores extends Record<Condition, number[]> {
	readonly root: PlannedTurn | undefined;
}

interface Sample {
	readonly scores: Scores[];
	runs: number;
	paid: number;
	completed: number;
	triggered?: number;
}

/** Plan once against the Baseline Condition. Judge against the Pin when there is one. */
export function runTrial({ role, cases, pin, roots, draw }: Trial) {
	const sample: Sample = {
		scores: Array.from({ length: cases }, (_, index) => ({
			baseline: [],
			plugin: [],
			root: roots?.get(String(index)),
		})),
		runs: 0,
		paid: 0,
		completed: 0,
	};
	const first = drawWave(sample, draw, FIRST_WAVE);
	const runs = plannedRuns(
		first,
		{
			runs: FIRST_WAVE,
			maxRuns: DEFAULT_MAX_RUNS,
		},
		cases,
	);
	const final = runs === FIRST_WAVE ? first : drawWave(sample, draw, runs);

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
	const result = judgeRole(
		role,
		typeof pin === 'undefined' ? hypothesisOf(role) : NON_REGRESSION,
		judged,
		roots,
	);
	// A Pin changes the reference for the Verdict. The Waves always compare against Baseline.
	const budget = { runs, maxRuns: DEFAULT_MAX_RUNS };
	const { reason } =
		typeof pin === 'undefined'
			? waveStopOf(final, budget, result.evidence)
			: waveStopOf(final, budget);
	return { ...result, reason, finished: cases * CONDITIONS.length * runs, ...counts };
}

/** Append only the new Attempts. The planner counts Cases with completed Runs on both sides. */
function drawWave(sample: Sample, draw: Trial['draw'], end: number) {
	for (const [index, scores] of sample.scores.entries()) {
		for (const condition of CONDITIONS) {
			for (let attempt = sample.runs; attempt < end; ++attempt) {
				const { score, status, reused, triggered } = draw(index, condition, attempt);
				if (reused !== true) ++sample.paid;
				if (typeof triggered !== 'undefined') {
					sample.triggered =
						(sample.triggered ?? 0) + (triggered && status === 'completed' ? 1 : 0);
				}
				if (status !== 'completed') continue;
				++sample.completed;
				scores[condition].push(score);
			}
		}
	}
	sample.runs = end;
	return countedCases(sample.scores);
}

export type Outcome = ReturnType<typeof runTrial>;

export type Random = () => number;

export interface Scenario {
	readonly name: string;
	readonly deterministic?: true;
	/** The false Verdict whose rate the calibration check bounds. Omit it for diagnostic scenarios. */
	readonly falseVerdict?: RoleVerdict['verdict'];
	readonly sample: (random: Random) => Readonly<Record<string, Outcome>>;
}
