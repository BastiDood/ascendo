import { max } from 'd3-array';
import { scaleLinear } from 'd3-scale';

/** The span of the axis that every interval plot of a page shares, symmetric around no change. */
export interface Domain {
	readonly extent: number;
}

/** The smallest extent, in steps of 25 points, that holds every bound and every floor. */
export function domainOf(values: readonly number[]) {
	const largest = Math.max(0.25, max(values, value => Math.abs(value)) ?? 0);
	return { extent: Math.ceil(largest / 0.25) * 0.25 } satisfies Domain;
}

/** Where a difference sits on the axis, as a percentage of its width; one beyond the axis sits at its end. */
export function positionOf({ extent }: Domain, value: number) {
	return `${scaleLinear([-extent, extent], [0, 100]).clamp(true)(value)}%`;
}
