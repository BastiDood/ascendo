import { formatRate, percentChangeSign } from '@ascendo/format';

/** The plotted curve and its interactive readings share the same observations. */
export interface ReliabilityPanel {
	readonly condition: 'baseline' | 'plugin';
	readonly label: string;
	readonly points: readonly ReliabilityPoint[];
}

/** Both rates at the same number of Runs. */
export interface ReliabilityPoint {
	readonly k: number;
	readonly any: number;
	readonly every: number;
}

/** A positive Mixed rate remains distinct from a tie at the display precision. */
export function formatMixedRate(any: number, every: number) {
	const mixed = Math.max(0, any - every);
	return mixed > 0 && percentChangeSign(mixed) === 0 ? '<0.01%' : formatRate(mixed);
}
