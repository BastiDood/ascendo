import type { BrowserBundle } from './contract.ts';

/** The publication build embeds the browser assets alongside the server components. */
declare const REPORT_ASSETS: BrowserBundle;

export const bundle = REPORT_ASSETS;
export { renderDocument, renderSection } from '#html/index.tsx';
