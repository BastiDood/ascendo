/** The values that an axis spans, the ticks that it labels, and how it prints a tick. */
export interface Axis {
	readonly domain: readonly [number, number];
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
 * An axis from `min` to `max`, widened to the nearest ticks. A tick step is 1, 2, or 5 times a power
 * of ten, the smallest that keeps the ticks to about `count`. An axis of one value spans 1.
 */
export function axisOf({ min, max, count, format }: AxisRange) {
	const top = max > min ? max : min + 1;
	const raw = (top - min) / count;
	const power = 10 ** Math.floor(Math.log10(raw));
	const step = power * ([1, 2, 5].find(factor => factor * power >= raw) ?? 10);
	const low = Math.floor(min / step) * step;
	const high = Math.ceil(top / step) * step;
	const ticks = Array.from({ length: Math.round((high - low) / step) + 1 }, (_, index) =>
		// A sum of steps drifts in binary, such as 0.30000000000000004; twelve digits drop the drift.
		Number((low + index * step).toPrecision(12)),
	);
	return { domain: [low, high], ticks, format } satisfies Axis;
}

/** Where a value of an axis sits between two pixels, the start for the low end of the axis. */
export function scaleOf({ domain: [low, high] }: Axis, [start, end]: readonly [number, number]) {
	return (value: number) => start + ((value - low) / (high - low)) * (end - start);
}
