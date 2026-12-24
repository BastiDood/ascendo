import { AscendoError } from '@ascendo/core';

/** The report that `open_report` shows when the call names no report ID. */
export interface DefaultReport {
	readonly id: string;
	/** The current Pin when its report no longer exists among the local reports. */
	readonly missingPin?: string;
}

/**
 * Prefer the current Pin of the Harness. Fall back to the newest local report when the Harness has
 * no Pin or its pinned report was cleaned up.
 *
 * @param ids Local report IDs from newest to oldest.
 * @param pin Report ID of the current Pin.
 */
export function defaultReport(harness: string, ids: Iterable<string>, pin?: string): DefaultReport {
	const reports = Iterator.from(ids);
	const { value: latest } = reports.next();
	if (typeof latest === 'undefined') {
		throw new AscendoError(`No local reports for \`${harness}\`. Run an evaluation first.`);
	}
	if (typeof pin === 'undefined') return { id: latest };
	return latest === pin || reports.some(id => id === pin)
		? { id: pin }
		: { id: latest, missingPin: pin };
}
