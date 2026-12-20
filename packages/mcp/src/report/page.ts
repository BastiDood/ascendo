import type { Report } from '@ascendo/reporter';

/**
 * The `_meta` key of a Tool result that carries the page markup for the report App. The host passes
 * `_meta` to the App. The model reads only the content and the structured content.
 */
export const PAGE_META = 'ascendo/page';

/** The HTML Reporter renders every report page that the server offers. */
interface Renderer {
	readonly renderStandalone: (report: Report) => string;
	readonly renderShell: (script: string) => string;
	readonly renderBody: (report: Report) => string;
}

export type LoadRenderer = () => Promise<Renderer>;
