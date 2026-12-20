import type { ReportAssets } from './contract.ts';

/** The publication build embeds the browser assets alongside the server components. */
declare const REPORT_ASSETS: ReportAssets;

export const assets = REPORT_ASSETS;
export { renderDocument } from '#html/index.tsx';
