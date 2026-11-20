export interface GraderOutcome {
	readonly id: string;
	readonly weight: number;
	readonly required: boolean;
	readonly score: number;
	rationale?: string;
}

export function scoreRun(outcomes: readonly GraderOutcome[], threshold: number) {
	const failsRequirement = outcomes.some(({ required, score }) => required && score < 1);
	const score = failsRequirement ? 0 : weightedMean(outcomes);
	return { score, passed: score >= threshold };
}

function weightedMean(outcomes: readonly GraderOutcome[]) {
	const weight = outcomes.reduce((total, { weight }) => total + weight, 0);
	// Without weight, nothing showed that the run succeeded.
	if (weight === 0) return 0;

	const sum = outcomes.reduce((total, { weight, score }) => total + weight * score, 0);
	return sum / weight;
}

export type Summary = ReturnType<typeof summarize>;

/** Each task counts equally, whatever its number of runs. */
export function summarizeSuite(tasks: readonly Summary[]) {
	const depth = tasks.length === 0 ? 0 : Math.min(...tasks.map(({ runs }) => runs));
	return {
		tasks: tasks.length,
		mean: average(tasks.map(({ mean }) => mean)),
		passAtK: atDepth(passAtK),
		passHatK: atDepth(passHatK),
	};

	function atDepth(rate: typeof passAtK) {
		return Array.from({ length: depth }, (_, index) =>
			average(tasks.map(({ runs, passes }) => rate({ runs, passes, k: index + 1 }))),
		);
	}
}

export type SuiteSummary = ReturnType<typeof summarizeSuite>;

/** The part of a run that its summary reads. */
export interface ScoredRun {
	readonly task: string;
	readonly baseline: boolean;
	readonly score: number;
	readonly graders: readonly GraderOutcome[];
}

type RunsSummary = ReturnType<typeof summarizeRuns>;

export interface TaskSummary extends RunsSummary {
	readonly id: string;
	/** The aggregates of the baseline runs, only in an ablation. */
	baseline?: RunsSummary;
}

/** A task without baseline runs already runs without skills, so its own runs are its baseline. */
export function summarizeTasks(
	ids: readonly string[],
	runs: readonly ScoredRun[],
	threshold: number,
	ablation: boolean,
) {
	const summaries: TaskSummary[] = [];
	const baselines: Summary[] = [];
	for (const id of ids) {
		const own = runs.filter(({ task, baseline }) => task === id && !baseline);
		const summary: TaskSummary = { id, ...summarizeRuns(own, threshold) };
		if (ablation) {
			const ablated = runs.filter(({ task, baseline }) => task === id && baseline);
			summary.baseline = summarizeRuns(ablated.length > 0 ? ablated : own, threshold);
			baselines.push(summary.baseline.summary);
		}
		summaries.push(summary);
	}
	return { summaries, baselines };
}

function summarizeRuns(runs: readonly ScoredRun[], threshold: number) {
	const graders = Map.groupBy(
		runs.flatMap(({ graders: outcomes }) => outcomes),
		({ id: grader }) => grader,
	);

	const scores = runs.map(({ score }) => score);
	return {
		summary: summarize(scores, threshold),
		graders: graders
			.entries()
			.map(([grader, outcomes]) => {
				const graderScores = outcomes.map(({ score }) => score);
				return { id: grader, summary: summarize(graderScores, threshold) };
			})
			.toArray(),
	};
}

export function summarize(scores: readonly number[], threshold: number) {
	const runs = scores.length;
	const { length: passes } = scores.filter(score => score >= threshold);

	return {
		runs,
		passes,
		mean: average(scores),
		passAtK: Array.from({ length: runs }, (_, index) =>
			passAtK({ runs, passes, k: index + 1 }),
		),
		passHatK: Array.from({ length: runs }, (_, index) =>
			passHatK({ runs, passes, k: index + 1 }),
		),
	};
}

function average(values: readonly number[]) {
	if (values.length === 0) return 0;
	return values.reduce((total, value) => total + value, 0) / values.length;
}

/** The unbiased estimator of Chen et al. (2021), as a product so that no binomial coefficient overflows. */
export function passAtK({ runs, passes, k }: PassSample) {
	if (runs - passes < k) return 1;

	let fail = 1;
	for (let i = runs - passes + 1; i <= runs; ++i) fail *= 1 - k / i;
	return 1 - fail;
}

/** C(passes, k) / C(runs, k), as a product so that no binomial coefficient overflows. */
export function passHatK({ runs, passes, k }: PassSample) {
	if (passes < k) return 0;

	let pass = 1;
	for (let i = 0; i < k; ++i) pass *= (passes - i) / (runs - i);
	return pass;
}

export interface PassSample {
	readonly runs: number;
	readonly passes: number;
	readonly k: number;
}
