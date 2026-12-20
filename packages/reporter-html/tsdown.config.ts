import { fileURLToPath } from 'node:url';

import { defineConfig } from 'tsdown';

import { buildAssets } from './src/render/assets.ts';
import { SOLID } from './src/render/plugins.ts';

export default defineConfig({
	entry: { index: 'src/index.ts', render: 'src/render/index.ts', browser: 'src/browser.ts' },
	alias: {
		'#render/development.ts': fileURLToPath(import.meta.resolve('#render/production.ts')),
	},
	define: { REPORT_ASSETS: JSON.stringify(await buildAssets()) },
	failOnWarn: true,
	suppressWarnings: 'tsrs support is highly experimental',
	dts: { generator: 'tsrs' },
	exports: { devExports: true },
	// Declaration generation follows the development entry. Keep its native tools external.
	deps: {
		onlyBundle: [],
		neverBundle: ['@solidjs/compiler', '@tailwindcss/postcss', 'postcss', 'rolldown'],
	},
	plugins: [SOLID],
});
