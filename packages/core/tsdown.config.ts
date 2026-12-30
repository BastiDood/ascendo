import { defineConfig } from 'tsdown';

export default defineConfig({
	entry: {
		index: 'src/index.ts',
		database: 'src/database.ts',
		harness: 'src/harness/index.ts',
		presets: 'src/presets/index.ts',
		'presets/marked': 'src/presets/marked.ts',
	},
	failOnWarn: true,
	suppressWarnings: 'tsrs support is experimental',
	dts: { generator: 'tsrs' },
	exports: { devExports: true },
});
