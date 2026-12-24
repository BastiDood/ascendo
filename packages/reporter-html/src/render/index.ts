import { bundle, createRenderer } from '#render/compile/development.ts';

export type { AssetBase } from './contract.ts';

export const assets = {
	...bundle.files,
	[bundle.script.name]: bundle.script.source,
	[bundle.stylesheet.name]: bundle.stylesheet.source,
} satisfies Readonly<Record<string, string>>;

export const { renderBody, renderDocument, renderShell, renderStandalone, stylesheet } =
	createRenderer(bundle);
