import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';

import { transformSync } from 'rolldown/utils';

import { compileSolid } from './compile.ts';

/** The components, which the package ships as sources. Their imports stay below this directory or name a package. */
const { href: COMPONENTS } = new URL('./', import.meta.resolve('#html/index.tsx'));

const decoder = new TextDecoder();

/**
 * Node cannot compile JSX, and below `node_modules` it also refuses to strip types. So Solid compiles
 * the JSX of each component for the server as Node loads it, and Rolldown strips the types.
 */
registerHooks({
	load(url, context, next) {
		if (!url.startsWith(COMPONENTS) || !/\.tsx?$/v.test(url)) return next(url, context);

		const { source } = next(url, { ...context, format: 'module' });
		const filename = fileURLToPath(url);
		const text = typeof source === 'string' ? source : decoder.decode(source);
		const typescript = filename.endsWith('.tsx')
			? compileSolid({ source: text, filename, generate: 'ssr' })
			: text;

		// The compiled component has no JSX left, so it parses as TypeScript.
		const { code, errors } = transformSync(filename.replace(/\.tsx$/v, '.ts'), typescript);
		if (errors.length > 0) throw new AggregateError(errors, `Cannot compile ${filename}`);

		return { format: 'module', source: code, shortCircuit: true };
	},
});
