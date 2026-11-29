import { defineConfig } from 'tsdown';

export default defineConfig({
	entry: {
		index: 'src/index.ts',
		presets: 'src/presets/index.ts',
		adapter: 'src/adapter/index.ts',
	},
	dts: true,
});
