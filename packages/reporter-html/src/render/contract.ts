import type { Report } from '@ascendo/reporter';

/** Where a page finds the shared assets, relative to the page itself. */
export interface AssetLinks {
	readonly script: string;
	readonly stylesheet: string;
}

export interface Asset {
	/** Carries the hash of the contents, so that a page of another version never loads it. */
	readonly name: string;
	readonly contents: string | Uint8Array;
}

/** The browser script and the stylesheet, which every page of this version shares. */
export interface ReportAssets {
	readonly script: Asset;
	readonly stylesheet: Asset;
}

export interface Renderer {
	readonly assets: ReportAssets;
	readonly renderDocument: (report: Report, links: AssetLinks) => string;
}
