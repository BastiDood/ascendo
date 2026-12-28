import { lstat, mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, parse } from 'node:path';

import type { Report } from '@ascendo/reporter';

import type { AssetBase } from './render/index.ts';

/** The directory of the script and the stylesheet that the pages of every harness share. */
const ASSETS = '+assets';

export interface WrittenReport {
	readonly harness: string;
	/** The JSON file of the report, which names its page. */
	readonly file: string;
	readonly report: Report;
}

interface Renderer {
	readonly assets: Readonly<Record<string, string>>;
	readonly renderDocument: (report: Report, assetBase: AssetBase) => string;
}

export async function writeReports(
	directory: string,
	{ assets, renderDocument }: Renderer,
	reports: readonly WrittenReport[],
) {
	const destination = join(directory, ASSETS);
	await mkdir(destination, { recursive: true });
	await finishWrites(
		Object.entries(assets).map(
			async ([name, contents]) => await writeAsset(join(destination, name), contents),
		),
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

async function writeAsset(path: string, contents: string) {
	const size = Buffer.byteLength(contents);
	if (await hasAsset(path, size)) return;

	await using staged = new StagedAsset(path);
	await writeFile(staged.path, contents, { flag: 'wx' });

	try {
		await rename(staged.path, path);
	} catch (error) {
		// Windows can deny replacement when another Invocation has just published the asset.
		const denied = Error.isError(error) && 'code' in error && error.code === 'EPERM';
		if (!denied) throw error;

		const exists = await hasAsset(path, size);
		if (!exists) throw error;
	}
}

/** Disposal deletes an asset that never moved into place. */
class StagedAsset {
	readonly path: string;

	constructor(target: string) {
		this.path = `${target}.${crypto.randomUUID()}.tmp`;
	}

	async [Symbol.asyncDispose]() {
		await rm(this.path, { force: true });
	}
}

/** The filename identifies the contents. A different size reveals a truncated asset. */
async function hasAsset(path: string, size: number) {
	try {
		const file = await lstat(path);
		if (!file.isFile()) throw new Error(`Expected a report asset file at \`${path}\`.`);
		return file.size === size;
	} catch (error) {
		if (!Error.isError(error) || !('code' in error) || error.code !== 'ENOENT') throw error;
		return false;
	}
}

/** Where the page of a report goes and how it links the assets. A harness named `assets` stays apart from them. */
export function layoutOf(
	directory: string,
	{ harness, file }: Pick<WrittenReport, 'harness' | 'file'>,
) {
	const { name: stem } = parse(file);
	const fraction = '0000-00-00T000000'.length;
	const zone = stem.indexOf('Z-', fraction);
	const name =
		stem[fraction] === '.' && zone > fraction
			? stem.slice(0, fraction) + stem.slice(zone)
			: stem;
	return {
		page: join(directory, '+harnesses', harness, `${name}.html`),
		assetBase: `../../${ASSETS}/` as const,
	};
}
