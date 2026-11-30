import { transform } from '@solidjs/compiler';

interface Component {
	readonly source: string;
	readonly filename: string;
	/** `ssr` renders the page in Node, and `dom` hydrates its islands in the browser. */
	readonly generate: 'ssr' | 'dom';
}

/**
 * The JSX of a component as Solid's TypeScript output. Both sides emit hydration keys, so that the
 * browser claims the server markup.
 */
export function compileSolid({ source, filename, generate }: Component) {
	const { code } = transform(source, { filename, generate, hydratable: true });
	return code;
}
