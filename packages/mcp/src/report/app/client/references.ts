import { REPORT_ID, REPORT_ROOT } from '#report/address.ts';

const HARNESS = /^[a-z0-9]+(?:-[a-z0-9]+)*$/v;

export interface ReportReference {
	readonly harness: string;
	readonly base: string;
}

/** Only navigate to sections of local reports named in the completed Tool result. */
export function* reportReferences(content: unknown) {
	if (
		typeof content !== 'object' ||
		content === null ||
		!('reports' in content) ||
		!Array.isArray(content.reports)
	) {
		return;
	}

	const reports: readonly unknown[] = content.reports;
	for (const report of reports) {
		if (typeof report !== 'object' || report === null || !('json' in report)) continue;

		const uri = report.json;
		if (typeof uri !== 'string' || !uri.startsWith(REPORT_ROOT) || !uri.endsWith('.json')) {
			continue;
		}

		const base = uri.slice(0, -'.json'.length);
		const slash = base.indexOf('/', REPORT_ROOT.length);
		if (slash === -1) continue;

		const harness = base.slice(REPORT_ROOT.length, slash);
		if (HARNESS.test(harness) && REPORT_ID.test(base.slice(slash + 1))) {
			yield { harness, base };
		}
	}
}
