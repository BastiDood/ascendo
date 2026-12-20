interface Timestamp {
	readonly dateTime: string;
	textContent: string | null;
}

/** Localize the time elements of a report or a newly inserted section. */
export function localizeTimestamps(elements: Iterable<Timestamp>) {
	if (typeof Temporal === 'undefined') return;

	for (const element of elements) {
		let instant: Temporal.Instant;
		try {
			instant = Temporal.Instant.from(element.dateTime);
		} catch (error) {
			if (error instanceof RangeError) continue;
			throw error;
		}

		element.textContent = instant.toLocaleString([], {
			dateStyle: 'medium',
			timeStyle: 'short',
		});
	}
}
