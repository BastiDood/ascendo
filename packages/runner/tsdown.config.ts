import { defineConfig } from 'tsdown';

export default defineConfig({
	entry: {
		'run/inlined': 'src/run/inlined.ts',
		'run/isolated': 'src/run/isolated.ts',
		'list/inlined': 'src/list/inlined.ts',
		'list/isolated': 'src/list/isolated.ts',
		'clean/inlined': 'src/clean/inlined.ts',
		'clean/isolated': 'src/clean/isolated.ts',
		worker: 'src/worker.ts',
		pin: 'src/run/pin/manage/index.ts',
		report: 'src/reports.ts',
		sync: 'src/sync/sync.ts',
	},
	failOnWarn: true,
	suppressWarnings: 'tsrs support is highly experimental',
	dts: { generator: 'tsrs' },
	exports: { devExports: true, exclude: ['worker'] },
});
