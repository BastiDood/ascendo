import { bundle, createRenderer } from '#render/compile/development.ts';

export type { ReportSection, AssetBase } from './contract.ts';

export const assets: Readonly<Record<string, string>> = bundle.files;

export const { renderDocument, renderSection, renderShell, renderStandalone, stylesheet } =
	createRenderer(bundle);
