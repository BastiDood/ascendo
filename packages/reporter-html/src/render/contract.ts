interface BrowserAsset {
	readonly name: string;
	readonly source: string;
}

/** The browser entry points and any additional text files that the build emits. */
export interface BrowserBundle {
	readonly script: BrowserAsset;
	readonly stylesheet: BrowserAsset;
	readonly files: Readonly<Record<string, string>>;
}

/** A directory URL ending in a slash. Use `./` for assets beside the page. */
export type AssetBase = `${string}/`;
