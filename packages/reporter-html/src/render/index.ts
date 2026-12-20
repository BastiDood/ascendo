import { bundle, createRenderer } from '#render/compile/development.ts';

export type { AssetBase } from './contract.ts';

export const assets: Readonly<Record<string, string>> = bundle.files;

export const { renderBody, renderDocument, renderShell, renderStandalone, stylesheet } =
	createRenderer(bundle);
