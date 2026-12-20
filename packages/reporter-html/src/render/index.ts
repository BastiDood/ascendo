import type { Report } from '@ascendo/reporter';

import {
	bundle,
	renderDocument as documentOf,
	renderSection as sectionOf,
} from '#render/development.ts';

import type { ReportSection } from './contract.ts';

export type { ReportSection } from './contract.ts';

/** Static markup without the document shell. */
export const renderSection: (report: Report, section: ReportSection) => string = sectionOf;

export const assets: Readonly<Record<string, string>> = bundle.files;

const css = assets[bundle.stylesheet];
if (typeof css === 'undefined') throw new TypeError('Missing report stylesheet.');

/** Compiled CSS for hosts that embed report fragments. */
export const stylesheet = css;

/** A directory URL ending in a slash. Use `./` for assets beside the page. */
export type AssetBase = `${string}/`;

/** Render a full page or a single section with relative or absolute asset URLs. */
export function renderDocument(report: Report, assetBase: AssetBase, section?: ReportSection) {
	return documentOf(
		report,
		{ script: assetBase + bundle.script, stylesheet: assetBase + bundle.stylesheet },
		section,
	);
}
