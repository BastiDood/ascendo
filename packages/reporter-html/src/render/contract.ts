interface BrowserAsset {
	readonly name: string;
	readonly source: string;
}

/** The two assets shared by all saved reports. */
export interface BrowserBundle {
	readonly script: BrowserAsset;
	readonly stylesheet: BrowserAsset;
}

/** A directory URL ending in a slash. Use `./` for assets beside the page. */
export type AssetBase = `${string}/`;
