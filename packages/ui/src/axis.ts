import { scaleLinear, type ScaleLinear } from 'd3-scale';

/** The scale of an axis onto percentages of its length, the ticks that it labels, and how it prints a tick. */
export interface Axis {
	readonly scale: ScaleLinear<number, number>;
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

/** An axis from `min` to `max`, widened to round ticks. An axis of one value spans 1. */
export function axisOf({ min, max, count, format }: AxisRange) {
	const scale = scaleLinear([min, max > min ? max : min + 1], [0, 100]).nice(count);
	return { scale, ticks: scale.ticks(count), format } satisfies Axis;
}
