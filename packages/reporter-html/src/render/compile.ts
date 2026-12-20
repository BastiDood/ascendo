import { transform } from '@solidjs/compiler';

interface Component {
	readonly source: string;
	readonly filename: string;
}

export function compileSolid({ source, filename }: Component) {
	const { code } = transform(source, { filename, generate: 'ssr', hydratable: false });
	return code;
}
