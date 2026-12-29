import { ok } from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

import { build } from 'rolldown';

import type { BrowserBundle } from '#render/contract.ts';

import { solid, TAILWIND } from './plugins.ts';

/** A single classic script runs from `file:` without cross-origin module requests. */
export async function buildAssets() {
	const {
		output: [script, stylesheet, extra],
	} = await build({
		input: fileURLToPath(import.meta.resolve('./browser.ts')),
		platform: 'browser',
		write: false,
		plugins: [solid('dom'), TAILWIND],
		output: {
			format: 'iife',
			codeSplitting: false,
			minify: true,
			entryFileNames: 'report-[hash].js',
			assetFileNames: 'report-[hash][extname]',
		},
	});
	ok(
		stylesheet?.type === 'asset' &&
			stylesheet.fileName.endsWith('.css') &&
			typeof stylesheet.source === 'string' &&
			typeof extra === 'undefined',
		'Expected one report script and one stylesheet.',
	);
	return {
		script: { name: script.fileName, source: script.code },
		stylesheet: { name: stylesheet.fileName, source: stylesheet.source },
	} satisfies BrowserBundle;
}
