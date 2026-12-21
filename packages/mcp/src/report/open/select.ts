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
export function defaultReport(
	harness: string,
	ids: readonly string[],
	pin?: string,
): DefaultReport {
	if (typeof pin !== 'undefined' && ids.includes(pin)) return { id: pin };

	const { value: latest } = ids.values().next();
	if (typeof latest === 'undefined') {
		throw new AscendoError(`No local reports for \`${harness}\`. Run an evaluation first.`);
	}
	return typeof pin === 'undefined' ? { id: latest } : { id: latest, missingPin: pin };
}
