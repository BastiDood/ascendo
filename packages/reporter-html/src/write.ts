import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, parse } from 'node:path';

import type { Report } from '@ascendo/reporter';

import type * as renderer from './render/index.ts';

/** The directory of the script and the stylesheet that the pages of every harness share. */
const ASSETS = 'assets';

export interface WrittenReport {
	readonly harness: string;
	/** The JSON file of the report, which names its page. */
	readonly file: string;
	readonly report: Report;
}

export async function writeReports(
	directory: string,
	reports: readonly WrittenReport[],
	{ assets, renderDocument }: Pick<typeof renderer, 'assets' | 'renderDocument'>,
) {
	const destination = join(directory, ASSETS);
	await mkdir(destination, { recursive: true });
	await finishWrites(
		Object.entries(assets).map(async ([name, contents]) => {
			await writeFile(join(destination, name), contents);
		}),
	);

	return await finishWrites(
		reports.map(async ({ harness, file, report }) => {
			const { page, assetBase } = layoutOf(directory, { harness, file });
			await mkdir(dirname(page), { recursive: true });
			await writeFile(page, renderDocument(report, assetBase));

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
export function layoutOf(
	directory: string,
	{ harness, file }: Pick<WrittenReport, 'harness' | 'file'>,
) {
	const { name } = parse(file);
	return {
		page: join(directory, 'harnesses', harness, `${name}.html`),
		assetBase: `../../${ASSETS}/` as const,
	};
}
