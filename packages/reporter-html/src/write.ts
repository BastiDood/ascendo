import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, parse } from 'node:path';

import type { Report } from '@ascendo/reporter';

import { buildAssets } from './assets.ts';
import { loadDocument } from './render.ts';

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

/**
 * Each report as an HTML page. The pages of one version share a script and a stylesheet. Each page
 * links them relatively. The directory thus stays portable as a whole.
 */
export async function writeHtmlReports(directory: string, reports: readonly WrittenReport[]) {
	if (reports.length === 0) return [];

	const [{ script, stylesheet }, renderDocument] = await Promise.all([
		buildAssets(),
		loadDocument(),
	]);

	const assets = join(directory, ASSETS);
	await mkdir(assets, { recursive: true });
	await finishWrites(
		[script, stylesheet].map(async ({ name, contents }) => {
			await writeFile(join(assets, name), contents);
		}),
	);

	return await finishWrites(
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

/** The caller can release the checkout as soon as this rejects. Drain sibling writes first. */
async function finishWrites<T>(writes: readonly Promise<T>[]) {
	const results = await Promise.allSettled(writes);
	return results.map(result => {
		if (result.status === 'rejected') throw result.reason;
		return result.value;
	});
}

/** Where the page of a report goes and how it links the assets. A harness named `assets` stays apart from them. */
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
