interface Spread {
	/** The standard deviation of true differences between Cases. */
	readonly between: number;
	/** The standard deviation of the noise in one difference with one Run per Condition. */
	readonly within: number;
}

// oxlint-disable-next-line slopstopper/prefer-scalar-constants -- the precision explorer passes the whole `Spread`
export const DEFAULT_SPREAD: Spread = { between: 0.15, within: 0.4 };

/** The 0.975 quantile of the standard normal distribution. */
const Z = 1.959963984540054;

/** The normal approximation to the 95% half width for independent Cases with equal Run counts. */
export function halfWidthOf({ between, within }: Spread, cases: number, runs: number) {
	const variance = (between ** 2 + within ** 2 / runs) / cases;
	return Z * Math.sqrt(variance);
}
