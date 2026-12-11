import type { Domain } from '@ascendo/ui/interval.tsx';
import { max } from 'd3-array';

/** The smallest extent in steps of 25 points that holds every bound and every floor. */
export function domainOf(values: readonly number[]) {
	const largest = Math.max(0.25, max(values, value => Math.abs(value)) ?? 0);
	return { extent: Math.ceil(largest / 0.25) * 0.25 } satisfies Domain;
}
