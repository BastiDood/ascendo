export interface PassCount {
	readonly passes: number;
	readonly runs: number;
}

interface Fraction {
	readonly numerator: bigint;
	readonly denominator: bigint;
}

export function rate(sample: PassCount | undefined) {
	if (typeof sample === 'undefined' || sample.runs === 0) return;
	return { numerator: BigInt(sample.passes), denominator: BigInt(sample.runs) };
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
