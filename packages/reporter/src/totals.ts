/** The sum of the values. Absent when one of them is unknown because a partial sum would understate it. */
export function knownTotal(values: Iterable<number | undefined>) {
	let total = 0;
	for (const value of values) {
		if (typeof value === 'undefined') return;
		total += value;
	}
	return total;
}
