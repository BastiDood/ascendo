import { fileURLToPath } from 'node:url';

import { defineConfig } from 'tsdown';

import { buildAssets } from './src/render/compile/assets.ts';
import { solid } from './src/render/compile/plugins.ts';

export default defineConfig({
	entry: { index: 'src/index.ts', render: 'src/render/index.ts' },
	alias: {
		'#render/compile/development.ts': fileURLToPath(
			import.meta.resolve('#render/compile/production.ts'),
		),
	},
	define: { REPORT_ASSETS: JSON.stringify(await buildAssets()) },
	failOnWarn: true,
	suppressWarnings: 'tsrs support is experimental',
	dts: { generator: 'tsrs' },
	exports: {
		devExports: true,
		customExports(exports, { isPublish }) {
			// The MCP build compiles the same page for the browser before publication.
			if (!isPublish) exports['./page'] = './src/render/page/index.tsx';
			return exports;
		},
	},
	// Declaration generation follows the development entry. Keep its native tools external.
	deps: {
		onlyBundle: [],
		neverBundle: ['@solidjs/compiler', '@tailwindcss/postcss', 'postcss', 'rolldown'],
	},
	plugins: [solid('ssr')],
});
