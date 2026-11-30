/** The span of the axis that every interval plot of a page shares, symmetric around no change. */
export interface Domain {
	readonly extent: number;
}

/** The smallest extent, in steps of 25 points, that holds every bound and every floor. */
export function domainOf(values: readonly number[]) {
	const largest = Math.max(0.25, ...values.map(value => Math.abs(value)));
	return { extent: Math.ceil(largest / 0.25) * 0.25 } satisfies Domain;
}

/** Where a difference sits on the axis, as a percentage of its width; one beyond the axis sits at its end. */
export function positionOf({ extent }: Domain, value: number) {
	const clamped = Math.max(-extent, Math.min(extent, value));
	return `${((clamped + extent) / (2 * extent)) * 100}%`;
}
