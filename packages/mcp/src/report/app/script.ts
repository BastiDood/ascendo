declare const APP_SCRIPT: string;
let source: string;
if (typeof APP_SCRIPT === 'undefined') {
	const { buildApp } = await import('./build.ts');
	source = await buildApp();
} else {
	source = APP_SCRIPT;
}
export const SCRIPT = source;
