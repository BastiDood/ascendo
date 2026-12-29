import { ok } from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

import { transform } from '@solidjs/compiler';
import { build } from 'rolldown';

const JSX_FILE = /\.[jt]sx$/v;

export async function buildApp() {
	const {
		output: [script, extra],
	} = await build({
		input: fileURLToPath(import.meta.resolve('./client/index.tsx')),
		platform: 'browser',
		write: false,
		plugins: [
			{
				name: 'solid',
				transform: {
					filter: { id: JSX_FILE },
					handler(source, filename) {
						const { code } = transform(source, {
							filename,
							generate: 'dom',
							hydratable: false,
						});
						return { code, moduleType: 'ts' };
					},
				},
			},
		],
		output: { format: 'es', minify: true, codeSplitting: false },
	});
	ok(typeof extra === 'undefined', 'Expected a single App script.');
	return script.code;
}
