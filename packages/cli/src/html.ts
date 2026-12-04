import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join, parse } from 'node:path';

import { localDirectory, type Report } from '@ascendo/core';
import type * as HtmlReporter from '@ascendo/reporter-html';

/** The directory of the script and the stylesheet that the pages of every harness share. */
const ASSETS = 'assets';

interface WrittenReport {
	readonly harness: string;
	/** The JSON file of the report, which names its page. */
	readonly file: string;
	readonly report: Report;
}

interface Layout extends Pick<WrittenReport, 'harness' | 'file'> {
	/** The names of the shared assets. */
	readonly script: string;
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

/** Deletes every page and every asset. Returns their directory. */
export async function cleanHtmlReports(root: string) {
	const directory = htmlDirectory(root);
	await rm(directory, { recursive: true, force: true });
	return directory;
}

/**
 * Each report as an HTML page. The pages of one version share a script and a stylesheet. Each page
 * links them relatively. The directory thus stays portable as a whole.
 */
export async function writeHtmlReports(
	reporter: typeof HtmlReporter,
	root: string,
	reports: readonly WrittenReport[],
) {
	if (reports.length === 0) return [];

	const [{ script, stylesheet }, renderDocument] = await Promise.all([
		reporter.buildAssets(),
		reporter.loadDocument(),
	]);

	const directory = htmlDirectory(root);
	const assets = join(directory, ASSETS);
	await mkdir(assets, { recursive: true });
	await Promise.all(
		[script, stylesheet].map(async ({ name, contents }) => {
			await writeFile(join(assets, name), contents);
		}),
	);

	return await Promise.all(
		reports.map(async ({ harness, file, report }) => {
			const { page, links } = layoutOf(directory, {
				harness,
				file,
				script: script.name,
				stylesheet: stylesheet.name,
			});
			await mkdir(dirname(page), { recursive: true });
			await writeFile(page, renderDocument(report, links));

			return { harness, page };
		}),
	);
}

/** The pages of every harness and the assets that they share. The CLI alone reads and writes it. */
function htmlDirectory(root: string) {
	return join(localDirectory(root), 'html');
}

/** Where the page of a report goes, and how it links the assets. A harness named `assets` stays apart from them. */
export function layoutOf(directory: string, { harness, file, script, stylesheet }: Layout) {
	const { name } = parse(file);
	return {
		page: join(directory, 'harnesses', harness, `${name}.html`),
		links: {
			script: `../../${ASSETS}/${script}`,
			stylesheet: `../../${ASSETS}/${stylesheet}`,
		},
	};
}
