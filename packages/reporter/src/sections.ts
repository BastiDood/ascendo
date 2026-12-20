/** Report sections in navigation order. */
export const REPORT_SECTIONS = ['summary', 'summary/settings', 'verdicts', 'cases'] as const;

export type ReportSection = (typeof REPORT_SECTIONS)[number];

export function sectionLabel(section: ReportSection) {
	switch (section) {
		case 'summary':
			return 'Summary';
		case 'summary/settings':
			return 'Settings';
		case 'verdicts':
			return 'Verdicts';
		case 'cases':
			return 'Cases';
	}
}
