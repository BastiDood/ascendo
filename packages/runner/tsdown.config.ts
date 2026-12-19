import { defineConfig } from 'tsdown';

export default defineConfig({
	entry: {
		'run/inlined': 'src/run/inlined.ts',
		'list/inlined': 'src/list/inlined.ts',
		'clean/inlined': 'src/clean/inlined.ts',
		pin: 'src/pin.ts',
		sync: 'src/sync/sync.ts',
	},
	failOnWarn: true,
	suppressWarnings: 'tsrs support is highly experimental',
	dts: { generator: 'tsrs' },
	exports: { devExports: true },
});
