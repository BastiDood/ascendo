/** Where a page finds the shared assets, relative to the page itself. */
export interface AssetLinks {
	readonly script: string;
	readonly stylesheet: string;
}

/**
 * The page renderer, which Node loads from the current sources of the components. The hook that
 * compiles them applies to the whole process, so that only a render registers it, before they load.
 */
export async function loadDocument() {
	await import('./hooks.ts');
	const { renderDocument } = await import('./html/index.tsx');
	return renderDocument;
}
