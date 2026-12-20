import { readFile } from 'node:fs/promises';

import tailwindcss from '@tailwindcss/postcss';
import postcss from 'postcss';
import type { Plugin } from 'rolldown';

import { compileSolid } from './compile.ts';

/** Compile the same components for server rendering and browser hydration. */
export function solid(generate: 'dom' | 'ssr') {
	return {
		name: 'solid',
		transform: {
			filter: { id: /\.tsx$/v },
			handler(source, filename) {
				return { code: compileSolid({ source, filename, generate }), moduleType: 'ts' };
			},
		},
	} satisfies Plugin;
}

/**
 * Tailwind builds each imported stylesheet from the classes of the sources that it names. The
 * stylesheet leaves the script as an asset of its own. Tailwind resolves its own `@import`.
 */
export const TAILWIND = {
	name: 'tailwind',
	load: {
		filter: { id: /\.css$/v },
		async handler(id) {
			const { css } = await postcss([tailwindcss({ optimize: { minify: true } })]).process(
				await readFile(id, 'utf8'),
				{ from: id },
			);
			this.emitFile({ type: 'asset', name: 'report.css', source: css });
			return { code: '', moduleType: 'js' };
		},
	},
} satisfies Plugin;
