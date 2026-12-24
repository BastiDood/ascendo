import { fileURLToPath } from 'node:url';

import { build } from 'rolldown';

import type { BrowserBundle } from '#render/contract.ts';

import { TAILWIND } from './plugins.ts';

/** The browser entry. It imports the stylesheet, so that one build makes both. */
const CLIENT = fileURLToPath(import.meta.resolve('./browser.ts'));

/** A classic script because a page opened from the file system cannot load a module script. */
export async function buildAssets() {
	const { output } = await build({
		input: CLIENT,
		platform: 'browser',
		write: false,
		plugins: [TAILWIND],
		output: {
			format: 'iife',
			minify: true,
			entryFileNames: 'report-[hash].js',
			assetFileNames: 'report-[hash][extname]',
		},
	});
	const script = Iterator.from(output)
		.filter(file => file.type === 'chunk')
		.find(({ isEntry }) => isEntry);
	if (typeof script === 'undefined') {
		throw new TypeError(`The build of \`${CLIENT}\` emitted no browser entry.`);
	}

	const stylesheet = output.find(({ fileName }) => fileName.endsWith('.css'));
	if (stylesheet?.type !== 'asset') {
		throw new Error(`The build of \`${CLIENT}\` emitted no stylesheet.`);
	}

	const decoder = new TextDecoder('utf-8', { fatal: true });
	const files: Record<string, string> = {};
	for (const file of output) {
		if (file === script || file === stylesheet) continue;

		const source = file.type === 'chunk' ? file.code : file.source;
		files[file.fileName] = typeof source === 'string' ? source : decoder.decode(source);
	}

	const css = stylesheet.source;
	return {
		script: { name: script.fileName, source: script.code },
		stylesheet: {
			name: stylesheet.fileName,
			source: typeof css === 'string' ? css : decoder.decode(css),
		},
		files,
	} satisfies BrowserBundle;
}
