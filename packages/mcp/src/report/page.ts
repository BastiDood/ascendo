import type { Report } from '@ascendo/reporter';

/**
 * The `_meta` key of a Tool result that carries the saved report for the App. The host passes
 * `_meta` to the App. The model reads only the content and the structured content.
 */
export const REPORT_META = 'ascendo/report';

/** The HTML Reporter renders every report page that the server offers. */
interface Renderer {
	readonly renderStandalone: (report: Report) => string;
	readonly renderShell: (script: string) => string;
}

export type LoadRenderer = () => Promise<Renderer>;
