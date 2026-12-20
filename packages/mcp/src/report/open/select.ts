import { AscendoError } from '@ascendo/core';

/** Local reports of one Harness and its current Pin. */
export interface HarnessReports {
	readonly harness: string;
	/** Local report IDs from newest to oldest. */
	readonly ids: readonly string[];
	/** Report ID of the current Pin, if one is selected. */
	readonly pin?: string;
}

export interface SelectedReport {
	readonly harness: string;
	readonly id: string;
	/** Whether this report is the current Pin of its Harness. */
	readonly pinned: boolean;
}

/** A current Pin whose report no longer exists among the local reports. */
export interface MissingPin {
	readonly harness: string;
	readonly report: string;
}

/**
 * Select one report per Harness. A prefix selects the reports of one Invocation. Without a
 * prefix, each Harness shows its current Pin. A Harness falls back to its newest local report
 * when it has no Pin or its pinned report is missing.
 */
export function selectReports(harnesses: Iterable<HarnessReports>, prefix?: string) {
	const reports: SelectedReport[] = [];
	const missingPins: MissingPin[] = [];
	for (const { harness, ids, pin } of harnesses) {
		if (typeof prefix !== 'undefined') {
			const matches = ids.filter(id => id.startsWith(prefix));
			const [id] = matches;
			if (typeof id === 'undefined') continue;
			if (matches.length > 1) {
				throw new AscendoError(
					`Ambiguous report ID ${prefix} for ${harness}: ${matches.join(', ')}.`,
				);
			}

			reports.push({ harness, id, pinned: id === pin });
			continue;
		}

		if (typeof pin !== 'undefined' && ids.includes(pin)) {
			reports.push({ harness, id: pin, pinned: true });
			continue;
		}

		if (typeof pin !== 'undefined') missingPins.push({ harness, report: pin });

		const [latest] = ids;
		if (typeof latest !== 'undefined') reports.push({ harness, id: latest, pinned: false });
	}

	if (reports.length > 0) return { reports, missingPins };
	throw new AscendoError(
		typeof prefix === 'undefined'
			? 'No local reports. Run an evaluation first.'
			: `No local report matches ${prefix}.`,
	);
}
