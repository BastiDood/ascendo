import { fileURLToPath } from 'node:url';

import { build } from 'rolldown';

import type { BrowserBundle } from './contract.ts';
import { solid, TAILWIND } from './plugins.ts';

/** The browser entry. It imports the stylesheet, so that one build makes both. */
const CLIENT = fileURLToPath(import.meta.resolve('#html/client/index.tsx'));

/** A classic script because a page opened from the file system cannot load a module script. */
export async function buildAssets() {
	const { output } = await build({
		input: CLIENT,
		platform: 'browser',
		write: false,
		resolve: { conditionNames: ['production', 'browser', 'import', 'default'] },
		transform: { define: { 'process.env.NODE_ENV': '"production"' } },
		plugins: [solid('dom'), TAILWIND],
		output: {
			format: 'iife',
			minify: true,
			entryFileNames: 'report-[hash].js',
			assetFileNames: 'report-[hash][extname]',
		},
	});
	const script = output.find(file => file.type === 'chunk' && file.isEntry);
	if (typeof script === 'undefined') {
		throw new TypeError(`The build of ${CLIENT} emitted no browser entry.`);
	}

	const stylesheet = output.find(({ fileName }) => fileName.endsWith('.css'));
	if (stylesheet?.type !== 'asset') {
		throw new Error(`The build of ${CLIENT} emitted no stylesheet.`);
	}

	const files: Record<string, string> = {};
	for (const file of output) {
		const source = file.type === 'chunk' ? file.code : file.source;
		files[file.fileName] =
			typeof source === 'string'
				? source
				: new TextDecoder('utf-8', { fatal: true }).decode(source);
	}
	return {
		script: script.fileName,
		stylesheet: stylesheet.fileName,
		files,
	} satisfies BrowserBundle;
}
