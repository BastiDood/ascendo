import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import type { Report } from '@ascendo/core';
import type * as HtmlReporter from '@ascendo/reporter-html';

/**
 * The shared assets, relative to each page. They sit next to the directory of each harness, so that
 * the pages of every harness share them.
 */
const ASSETS = '../assets';

interface WrittenReport {
	readonly harness: string;
	/** The JSON file of the report. */
	readonly file: string;
	readonly report: Report;
}

interface Layout {
	/** The JSON file of the report. */
	readonly file: string;
	/** The name of the shared stylesheet. */
	readonly stylesheet: string;
}

/** A missing module skips the HTML reports. Any other failure to load the reporter still fails. */
export async function importHtmlReporter() {
	try {
		return await import('@ascendo/reporter-html');
	} catch (error) {
		if (Error.isError(error) && 'code' in error && error.code === 'ERR_MODULE_NOT_FOUND') {
			return;
		}
		throw error;
	}
}

/**
 * Each report as an HTML page next to its JSON file. The pages of one version share a stylesheet and
 * link it relatively. The reports directory thus stays portable as a whole.
 */
export async function writeHtmlReports(
	reporter: typeof HtmlReporter,
	reports: readonly WrittenReport[],
) {
	if (reports.length === 0) return [];

	const [stylesheet, renderDocument] = await Promise.all([
		reporter.buildStylesheet(),
		reporter.loadDocument(),
	]);
	const pages = reports.map(({ harness, file, report }) => ({
		harness,
		report,
		layout: layoutOf({ file, stylesheet: stylesheet.name }),
	}));
	await Promise.all(
		new Set(pages.map(({ layout }) => layout.assets)).values().map(async directory => {
			await mkdir(directory, { recursive: true });
			await writeFile(join(directory, stylesheet.name), stylesheet.contents);
		}),
	);
	return await Promise.all(
		pages.map(async ({ harness, report, layout: { page, links } }) => {
			await writeFile(page, renderDocument(report, links));
			return { harness, page };
		}),
	);
}

/** Where the page of a report and its assets go, and how the page links the assets. */
export function layoutOf({ file, stylesheet }: Layout) {
	const page = file.replace(/\.json$/v, '.html');
	return {
		page,
		assets: join(dirname(page), ASSETS),
		links: { stylesheet: `${ASSETS}/${stylesheet}` },
	};
}
