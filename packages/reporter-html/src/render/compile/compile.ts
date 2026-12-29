import { transform } from '@solidjs/compiler';

interface Component {
	readonly source: string;
	readonly filename: string;
}

export function compileSolid({ source, filename }: Component, generate: 'ssr' | 'dom' = 'ssr') {
	const { code } = transform(source, {
		filename,
		generate,
		hydratable: filename.endsWith('.island.tsx'),
	});
	return code;
}
