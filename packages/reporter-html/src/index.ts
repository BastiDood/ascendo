import type { Report } from '@ascendo/reporter';

import { writeReports, type WrittenReport } from './write.ts';

/** Render a portable page without writing a report directory. */
export async function renderStandalone(report: Report) {
	const { renderDocument, links } = await import('./standalone.ts');
	return renderDocument(report, links);
}

/**
 * Each report as an HTML page. The pages of one version share a script and a stylesheet. Each page
 * links them relatively. The directory thus stays portable as a whole.
 */
export async function writeHtmlReports(directory: string, reports: readonly WrittenReport[]) {
	if (reports.length === 0) return [];

	const renderer = await import('./render/index.ts');
	return await writeReports(directory, reports, renderer);
}
