export interface Bounds {
	readonly min: number;
	readonly max: number;
}

// oxlint-disable-next-line slopstopper/prefer-scalar-constants -- the parser passes the whole `Bounds`
export const UNIT_INTERVAL = { min: 0, max: 1 } as const;
// oxlint-disable-next-line slopstopper/prefer-scalar-constants -- as above
export const PASS_RATE_CHANGE = { min: -1, max: 1 } as const;
// oxlint-disable-next-line slopstopper/prefer-scalar-constants -- as above
export const EFFECT_DROP = { min: 0, max: 2 } as const;

/** Equivalent ratios have one representation in reports. */
export function reduceRatio(numerator: number, per: number, { min, max }: Bounds) {
	if (numerator < min * per || numerator > max * per) return;
	if (numerator === 0) return { numerator: 0, per: 1 };

	let divisor = per;
	let remainder = Math.abs(numerator);
	while (remainder !== 0) {
		const next = divisor % remainder;
		divisor = remainder;
		remainder = next;
	}
	return { numerator: numerator / divisor, per: per / divisor };
}
