import type { Report } from '@ascendo/reporter';

import { bundle, renderDocument as documentOf } from '#render/development.ts';

export const assets: Readonly<Record<string, string>> = bundle.files;

/** A directory URL ending in a slash. Use `./` for assets beside the page. */
export type AssetBase = `${string}/`;

/** Render a full page with relative or absolute asset URLs. */
export function renderDocument(report: Report, assetBase: AssetBase) {
	return documentOf(
		report,
		{ script: assetBase + bundle.script, stylesheet: assetBase + bundle.stylesheet },
	);
}
