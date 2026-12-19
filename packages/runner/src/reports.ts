import { AscendoError } from '@ascendo/core';

import { listReports as entries, loadReport, type HarnessReport } from '#report.ts';
import { shareCheckout } from '#run/lock/index.ts';

export type { ReportFile } from '#report.ts';

export async function listReports(root: string, harness: string) {
	using _ = await shareCheckout(root);
	return await entries(root, harness);
}

/** Resolve a local report without executing the Suite or consulting the current Pin. */
export async function readReport({
	root,
	harness,
	id,
}: {
	readonly root: string;
	readonly harness: string;
	readonly id: string;
}) {
	using _ = await shareCheckout(root);
	if (!/^[a-fA-F0-9]{1,32}$/v.test(id)) {
		throw new AscendoError('Give a report ID or its hexadecimal prefix.');
	}

	const prefix = id.toLowerCase();
	const files = await entries(root, harness);
	const matches = files.filter(({ id }) => id.startsWith(prefix));
	const [entry] = matches;
	if (typeof entry === 'undefined') throw new AscendoError(`No report matches ${prefix}.`);
	if (matches.length > 1) {
		throw new AscendoError(
			`Ambiguous report ID ${prefix}: ${matches.map(({ id }) => id).join(', ')}.`,
		);
	}

	const report = await loadReport(harness, entry);
	if (typeof report === 'undefined') throw new AscendoError(`Invalid report at ${entry.file}.`);

	const result: HarnessReport = { report, file: entry.file, harness };
	return result;
}
