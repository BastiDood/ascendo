import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import tailwindcss from '@tailwindcss/postcss';
import postcss from 'postcss';

/** The stylesheet of the page. Tailwind takes its classes from the components beside it. */
const STYLESHEET = fileURLToPath(import.meta.resolve('#html/client/report.css'));

export interface Asset {
	/** Carries the hash of the contents, so that a page of another version never loads it. */
	readonly name: string;
	readonly contents: string;
}

/** The stylesheet, which every page of this version shares. The page runs no script. */
export async function buildStylesheet() {
	const { css } = await postcss([tailwindcss({ optimize: { minify: true } })]).process(
		await readFile(STYLESHEET, 'utf8'),
		{ from: STYLESHEET },
	);
	const hash = createHash('sha256').update(css).digest('hex').slice(0, 8);
	return { name: `report-${hash}.css`, contents: css } satisfies Asset;
}
