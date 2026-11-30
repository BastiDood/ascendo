import { fileURLToPath } from 'node:url';

import { build } from 'rolldown';

import { SOLID, TAILWIND } from './plugins.ts';

/** The browser entry. It imports the stylesheet, so that one build makes both. */
const CLIENT = fileURLToPath(import.meta.resolve('./html/client/index.tsx'));

export interface Asset {
	/** Carries the hash of the contents, so that a page of another version never loads it. */
	readonly name: string;
	readonly contents: string | Uint8Array;
}

/** The browser script and the stylesheet, which every page of this version shares. */
export interface ReportAssets {
	readonly script: Asset;
	readonly stylesheet: Asset;
}

/** A classic script, because a page opened from the file system cannot load a module script. */
export async function buildAssets() {
	const { output } = await build({
		input: CLIENT,
		platform: 'browser',
		write: false,
		resolve: { conditionNames: ['production', 'browser', 'import', 'default'] },
		transform: { define: { 'process.env.NODE_ENV': '"production"' } },
		plugins: [SOLID, TAILWIND],
		output: {
			format: 'iife',
			minify: true,
			entryFileNames: 'report-[hash].js',
			assetFileNames: 'report-[hash][extname]',
		},
	});
	const [script, ...assets] = output;
	const stylesheet = assets.find(({ fileName }) => fileName.endsWith('.css'));
	if (stylesheet?.type !== 'asset') {
		throw new Error(`The build of ${CLIENT} emitted no stylesheet.`);
	}
	return {
		script: { name: script.fileName, contents: script.code },
		stylesheet: { name: stylesheet.fileName, contents: stylesheet.source },
	} satisfies ReportAssets;
}
