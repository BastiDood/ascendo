import { bundle, createRenderer } from '#render/compile/development.ts';

export type { ReportSection } from '@ascendo/reporter';
export type { AssetBase } from './contract.ts';

export const assets: Readonly<Record<string, string>> = bundle.files;

export const { renderDocument, renderSection, renderShell, renderStandalone, stylesheet } =
	createRenderer(bundle);
