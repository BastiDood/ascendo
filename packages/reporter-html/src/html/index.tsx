import { shortReportId, type Report } from '@ascendo/reporter';
import { renderToString } from '@solidjs/web';

import type { ReportSection } from '#render/contract.ts';

import { Page, sections } from './client/page.tsx';

interface AssetLinks {
	readonly script: string;
	readonly stylesheet: string;
}

/** Static markup for an existing page. No document shell or browser assets. */
export function renderSection(report: Report, section: ReportSection) {
	const Section = sectionOf(section);
	return renderToString(() => <Section report={report} />, { noScripts: true });
}

/** Render the page with shared external assets. */
export function renderDocument(
	report: Report,
	{ script, stylesheet }: AssetLinks,
	section?: ReportSection,
) {
	const Content = typeof section === 'undefined' ? Page : sectionOf(section);
	const document = renderToString(
		() => (
			<html lang="en">
				<head>
					<meta charset="utf-8" />
					<meta name="viewport" content="width=device-width,initial-scale=1" />
					<title>{`Ascendo Report ${shortReportId(report.id)}`}</title>
					<link rel="stylesheet" href={stylesheet} />
					<script src={script} defer />
				</head>
				<body>
					<Content report={report} />
				</body>
			</html>
		),
		{ noScripts: true },
	);
	return `<!doctype html>${document}`;
}

function sectionOf(section: ReportSection) {
	if (!Object.hasOwn(sections, section)) {
		throw new RangeError(`Unknown report section: ${section}`);
	}
	return sections[section];
}
