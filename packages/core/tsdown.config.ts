import { defineConfig } from 'tsdown';

export default defineConfig({
	entry: {
		index: 'src/index.ts',
		database: 'src/database.ts',
		harness: 'src/harness/index.ts',
		presets: 'src/presets/index.ts',
	},
	failOnWarn: true,
	suppressWarnings: 'tsrs support is highly experimental',
	dts: { generator: 'tsrs' },
	exports: { devExports: true },
});
