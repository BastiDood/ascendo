import { scaleLinear } from 'd3-scale';

/** The domain of an axis widened to round ticks, the ticks that it labels, and how it prints a tick. */
export interface Axis {
	readonly domain: readonly [number, number];
	/** They run evenly from one end of the domain to the other. */
	readonly ticks: readonly number[];
	readonly format: (value: number) => string;
}

interface AxisRange extends Pick<Axis, 'format'> {
	readonly min: number;
	readonly max: number;
	/** About how many ticks the axis labels. */
	readonly count: number;
}

/**
 * An axis from `min` to `max`, widened to round ticks. An axis of one value spans 1. The axis holds
 * plain numbers. A consumer that exports an axis thus never names a type of `d3-scale`.
 */
export function axisOf({ min, max, count, format }: AxisRange) {
	const scale = scaleLinear([min, max > min ? max : min + 1], [0, 100]).nice(count);
	const [lower = min, upper = max] = scale.domain();
	return { domain: [lower, upper], ticks: scale.ticks(count), format } satisfies Axis;
}

/** Where a value sits on an axis in percentages of its length. */
export function positionOf({ domain: [lower, upper] }: Pick<Axis, 'domain'>, value: number) {
	return ((value - lower) / (upper - lower)) * 100;
}
