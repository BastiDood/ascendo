import { defineConfig } from 'tsdown';

export default defineConfig({
	entry: ['src/index.ts'],
	failOnWarn: true,
	suppressWarnings: 'tsrs support is highly experimental',
	dts: { generator: 'tsrs' },
	exports: { devExports: true },
});
