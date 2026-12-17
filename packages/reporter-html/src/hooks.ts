import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';

import { transformSync } from 'rolldown/utils';

import { compileSolid } from './compile.ts';

/**
 * The components of this package and of `@ascendo/ui`, which both ship as sources. Their imports stay
 * below these directories or name a package.
 */
const { href: REPORTER } = new URL('./', import.meta.resolve('#html/index.tsx'));
const { href: UI } = new URL('./', import.meta.resolve('@ascendo/ui/tone.ts'));
const COMPONENTS = [REPORTER, UI];

const decoder = new TextDecoder();

/**
 * Node cannot compile JSX. Below `node_modules` it also refuses to strip types. So Solid compiles the
 * JSX of each component for the server as Node loads it. Rolldown strips the types.
 */
registerHooks({
	load(url, context, next) {
		const jsx = url.endsWith('.tsx');
		const component = COMPONENTS.some(directory => url.startsWith(directory));
		const compiles = component && (jsx || url.endsWith('.ts'));
		if (!compiles) return next(url, context);

		const { source } = next(url, { ...context, format: 'module' });
		const filename = fileURLToPath(url);
		const text = typeof source === 'string' ? source : decoder.decode(source);
		let typescript: string;
		let parsed: string;
		if (jsx) {
			typescript = compileSolid({ source: text, filename, generate: 'ssr' });
			// The compiled component has no JSX left. It therefore parses as TypeScript.
			parsed = filename.slice(0, -1);
		} else {
			typescript = text;
			parsed = filename;
		}

		const { code, errors } = transformSync(parsed, typescript);
		if (errors.length > 0) throw new AggregateError(errors, `Cannot compile ${filename}`);

		return { format: 'module', source: code, shortCircuit: true };
	},
});
