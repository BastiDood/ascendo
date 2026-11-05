import { defineConfig } from 'tsdown';

export default defineConfig({
	entry: ['src/index.ts', 'src/presets.ts'],
	dts: true,
});
