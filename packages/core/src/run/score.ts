export interface GraderOutcome {
	readonly id: string;
	readonly weight: number;
	readonly required: boolean;
	readonly score: number;
	rationale?: string;
	error?: string;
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
	const mean = runs === 0 ? 0 : scores.reduce((total, score) => total + score, 0) / runs;

	return {
		runs,
		passes,
		mean,
		passAtK: Array.from({ length: runs }, (_, index) =>
			passAtK({ runs, passes, k: index + 1 }),
		),
		passHatK: Array.from({ length: runs }, (_, index) =>
			passHatK({ runs, passes, k: index + 1 }),
		),
	};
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
