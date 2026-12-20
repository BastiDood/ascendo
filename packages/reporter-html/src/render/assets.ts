import { fileURLToPath } from 'node:url';

import { build } from 'rolldown';

import { solid, TAILWIND } from './plugins.ts';

/** The browser entry. It imports the stylesheet, so that one build makes both. */
const CLIENT = fileURLToPath(import.meta.resolve('#html/client/index.tsx'));

/** A classic script because a page opened from the file system cannot load a module script. */
export async function buildAssets() {
	const {
		output: [script, ...assets],
	} = await build({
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
	const stylesheet = assets.find(({ fileName }) => fileName.endsWith('.css'));
	if (stylesheet?.type !== 'asset') {
		throw new Error(`The build of ${CLIENT} emitted no stylesheet.`);
	}

	return {
		script: { name: script.fileName, contents: script.code },
		stylesheet: {
			name: stylesheet.fileName,
			contents:
				typeof stylesheet.source === 'string'
					? stylesheet.source
					: new TextDecoder().decode(stylesheet.source),
		},
	};
}
