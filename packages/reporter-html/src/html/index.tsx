import { shortReportId, type Report } from '@ascendo/core';
import { renderToString } from '@solidjs/web';

import type { AssetLinks } from '#render.ts';

import { Page } from './client/page.tsx';

/** The document is static: every popover and collapsible is native HTML, so the page runs no script. */
export function renderDocument(report: Report, { stylesheet }: AssetLinks) {
	const document = renderToString(() => (
		<html lang="en">
			<head>
				<meta charset="utf-8" />
				<meta name="viewport" content="width=device-width,initial-scale=1" />
				<title>{`Ascendo Report ${shortReportId(report.id)}`}</title>
				<link rel="stylesheet" href={stylesheet} />
			</head>
			<body>
				<Page report={report} />
			</body>
		</html>
	));
	return `<!doctype html>${document}`;
}
