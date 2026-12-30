import { defineConfig } from 'tsdown';

export default defineConfig({
	loader: { '.md': 'text' },
	entry: {
		'run/inlined': 'src/run/inlined.ts',
		'run/isolated': 'src/run/isolated.ts',
		'list/inlined': 'src/list/inlined.ts',
		'list/isolated': 'src/list/isolated.ts',
		'clean/inlined': 'src/clean/inlined.ts',
		'clean/isolated': 'src/clean/isolated.ts',
		worker: 'src/isolate/worker.ts',
		pin: 'src/pin/index.ts',
		report: 'src/reports/index.ts',
		sync: 'src/sync/index.ts',
	},
	failOnWarn: true,
	suppressWarnings: 'tsrs support is experimental',
	dts: { generator: 'tsrs' },
	exports: { devExports: true, exclude: ['worker'] },
});
