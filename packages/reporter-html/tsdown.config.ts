import { fileURLToPath } from 'node:url';

import { defineConfig } from 'tsdown';

import { buildAssets } from './src/render/assets.ts';
import { solid } from './src/render/plugins.ts';

const renderer = fileURLToPath(new URL('src/render/index.ts', import.meta.url));

export default defineConfig({
	failOnWarn: true,
	suppressWarnings: 'tsrs support is highly experimental',
	dts: { generator: 'tsrs' },
	exports: { devExports: true },
	// Declaration generation follows the development entry. Keep its native tools external.
	deps: {
		onlyBundle: [],
		neverBundle: ['@solidjs/compiler', '@tailwindcss/postcss', 'postcss', 'rolldown'],
	},
	plugins: [
		solid('ssr'),
		{
			name: 'precompile-report',
			async load(id) {
				if (id !== renderer) return null;

				const assets = await buildAssets();
				return `
					import { renderDocument } from '#html/index.tsx';
					export async function loadDocument() { return renderDocument; }
					export async function buildAssets() { return ${JSON.stringify(assets)}; }
				`;
			},
		},
	],
});
