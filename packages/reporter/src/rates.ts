export interface PassCount {
	readonly passes: number;
	readonly runs: number;
}

interface Fraction {
	readonly numerator: bigint;
	readonly denominator: bigint;
}

/** `runs` must be positive. */
export function rate({ passes, runs }: PassCount) {
	return { numerator: BigInt(passes), denominator: BigInt(runs) };
}

export type Difference = ReturnType<typeof difference>;

/** Keep exact operands for subsequent comparisons. Round only the displayed value. */
export function difference(
	{ numerator: a, denominator: b }: Fraction,
	{ numerator: c, denominator: d }: Fraction,
) {
	const numerator = a * d - c * b;
	const denominator = b * d;
	return { numerator, denominator, value: Number(numerator) / Number(denominator) };
}
