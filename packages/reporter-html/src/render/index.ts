import type { RenderDocument } from './contract.ts';

export { buildAssets } from './assets.ts';

/** Load the document renderer for the current version of the browser assets. */
export async function loadDocument() {
	await import('./hooks.ts');
	const { renderDocument }: { renderDocument: RenderDocument } = await import('#html/index.tsx');
	return renderDocument;
}
