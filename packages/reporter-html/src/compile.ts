import { transform } from '@solidjs/compiler';

interface Component {
	readonly source: string;
	readonly filename: string;
}

/** The JSX of a component as Solid's TypeScript output, which renders the static page in Node. */
export function compileSolid({ source, filename }: Component) {
	const { code } = transform(source, { filename, generate: 'ssr', hydratable: false });
	return code;
}
