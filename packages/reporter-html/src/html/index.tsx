import { shortReportId, type Report } from '@ascendo/reporter';
import { HydrationScript, renderToString } from '@solidjs/web';
import { NoHydration } from 'solid-js';

import { Page } from './client/page.tsx';

/** Where a page finds the shared assets, relative to the page itself. */
export interface AssetLinks {
	readonly script: string;
	readonly stylesheet: string;
}

/**
 * The document is static except for its islands. The hydration script records the islands before the
 * deferred browser script claims them.
 */
export function renderDocument(report: Report, { script, stylesheet }: AssetLinks) {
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
					<Page report={report} />
				</body>
			</html>
		</NoHydration>
	));
	return `<!doctype html>${document}`;
}
