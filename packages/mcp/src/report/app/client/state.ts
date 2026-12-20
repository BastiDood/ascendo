import { REPORT_SECTIONS, sectionLabel, type ReportSection } from '@ascendo/reporter/sections';

import { REPORT_ID, REPORT_ROOT } from '#report/address.ts';

const HARNESS = /^[a-z0-9]+(?:-[a-z0-9]+)*$/v;

export interface ReportReference {
	readonly harness: string;
	readonly id: string;
	readonly base: string;
}

/** The report and section that the App shows. */
export interface ReportView {
	readonly report: ReportReference;
	readonly section: ReportSection;
}

export interface ReportState {
	readonly reports: readonly [ReportReference, ...ReportReference[]];
	readonly view: ReportView;
}

/** A message for the user or the reports that the App navigates. */
export type AppState = string | ReportState;

export const WAITING = 'Waiting for the report...';

/** The host started or cancelled the Tool call. */
interface CallEvent {
	readonly type: 'input' | 'cancelled';
}

interface FailedEvent {
	readonly type: 'failed';
	readonly message: string;
}

/** The completed Tool result with the host inputs that decide how to show it. */
interface ResultEvent {
	readonly type: 'result';
	readonly content: unknown;
	readonly isError: boolean;
	/** Whether the host can read server Resources for the App. */
	readonly resources: boolean;
	/** The View state that the host saved for this App instance. */
	readonly saved: unknown;
}

interface ReportEvent {
	readonly type: 'report';
	readonly report: ReportReference;
}

interface SectionEvent {
	readonly type: 'section';
	readonly section: ReportSection;
}

/** What the host or the user did. */
export type AppEvent = CallEvent | FailedEvent | ResultEvent | ReportEvent | SectionEvent;

/** Route every host and user event to the next state of the App. */
export function reduce(state: AppState, event: AppEvent): AppState {
	switch (event.type) {
		case 'input':
			return WAITING;
		case 'cancelled':
			return 'Cancelled before the report was ready.';
		case 'failed':
			return event.message;
		case 'result':
			return resultState(event);
		case 'report':
			return typeof state === 'string'
				? state
				: {
						reports: state.reports,
						view: { report: event.report, section: state.view.section },
					};
		case 'section':
			return typeof state === 'string'
				? state
				: {
						reports: state.reports,
						view: { report: state.view.report, section: event.section },
					};
	}
}

/** Tell the model which report and section the user sees. */
export function describeView({ report, section }: ReportView) {
	const json = `${report.base}.json`;
	return {
		text: `The user is viewing the ${sectionLabel(section)} section of report \`${report.id}\` for Harness \`${report.harness}\` in the Ascendo report App. Read \`${json}\` for its data.`,
		structuredContent: { harness: report.harness, report: report.id, section, json },
	};
}

function resultState({ content, isError, resources, saved }: ResultEvent): AppState {
	if (isError) return 'The report is unavailable. See the Tool result for details.';

	const [first, ...rest] = reportReferences(content);
	if (typeof first === 'undefined') return 'No reports were produced.';
	if (!resources) return 'Open the HTML report from the Tool result to view it in this host.';

	const reports = [first, ...rest] as const;
	return { reports, view: initialView(reports, content, saved) };
}

/** Only navigate to sections of local reports named in the completed Tool result. */
function* reportReferences(content: unknown) {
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
		const id = base.slice(slash + 1);
		if (HARNESS.test(harness) && REPORT_ID.test(id)) yield { harness, id, base };
	}
}

/**
 * Restore the view that the user saved for this App instance as `{ base, section }`. Otherwise
 * open the first report at the section that the Tool result requests.
 */
function initialView(
	reports: readonly [ReportReference, ...ReportReference[]],
	content: unknown,
	saved: unknown,
): ReportView {
	const restored = savedView(reports, saved);
	if (typeof restored !== 'undefined') return restored;

	const [report] = reports;

	if (typeof content === 'object' && content !== null && 'section' in content) {
		const requested = REPORT_SECTIONS.find(section => section === content.section);
		if (typeof requested !== 'undefined') return { report, section: requested };
	}
	return { report, section: REPORT_SECTIONS[0] };
}

function savedView(reports: readonly ReportReference[], saved: unknown) {
	if (typeof saved !== 'object' || saved === null) return;
	if (!('base' in saved) || !('section' in saved)) return;

	const report = reports.find(({ base }) => base === saved.base);
	const section = REPORT_SECTIONS.find(value => value === saved.section);
	if (typeof report === 'undefined' || typeof section === 'undefined') return;
	return { report, section };
}
