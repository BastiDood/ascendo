import { shortReportId, type Report } from '@ascendo/reporter';
import { HydrationScript, renderToString } from '@solidjs/web';
import { NoHydration } from 'solid-js';

import type { ReportSection } from '#render/contract.ts';

import { StaticFragment } from './client/island.tsx';
import { Page, sections } from './client/page.tsx';

interface AssetLinks {
	readonly script: string;
	readonly stylesheet: string;
}

/** Static markup for an existing page. No document shell or browser assets. */
export function renderSection(report: Report, section: ReportSection) {
	const Section = sectionOf(section);
	return renderToString(
		() => (
			<NoHydration>
				<StaticFragment value={true}>
					<Section report={report} />
				</StaticFragment>
			</NoHydration>
		),
		{ noScripts: true },
	);
}

/**
 * The document is static except for its islands. The hydration script records the islands before the
 * deferred browser script claims them.
 */
export function renderDocument(
	report: Report,
	{ script, stylesheet }: AssetLinks,
	section?: ReportSection,
) {
	const Content = typeof section === 'undefined' ? Page : sectionOf(section);
	const document = renderToString(() => (
		<NoHydration>
			<html lang="en">
				<head>
					<meta charset="utf-8" />
					<meta name="viewport" content="width=device-width,initial-scale=1" />
					<title>{`Ascendo Report ${shortReportId(report.id)}`}</title>
					<link rel="stylesheet" href={stylesheet} />
					<HydrationScript />
					<script src={script} defer />
				</head>
				<body>
					<Content report={report} />
				</body>
			</html>
		</NoHydration>
	));
	return `<!doctype html>${document}`;
}

function sectionOf(section: ReportSection) {
	if (!Object.hasOwn(sections, section)) {
		throw new RangeError(`Unknown report section: ${section}`);
	}
	return sections[section];
}
