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

function average(values: readonly number[]) {
	if (values.length === 0) return 0;
	return values.reduce((total, value) => total + value, 0) / values.length;
}

export interface PassSample {
	readonly runs: number;
	readonly passes: number;
	readonly k: number;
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
