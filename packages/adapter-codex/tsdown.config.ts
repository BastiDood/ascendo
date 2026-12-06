import { defineConfig } from 'tsdown';

export default defineConfig({
	entry: { index: 'src/index.ts' },
	failOnWarn: true,
	// TypeScript 7.0 emits declarations through the deprecated `tsgo` CLI, which warns on every build.
	suppressWarnings: [/generator on TypeScript 7\.0 is deprecated/v],
	dts: true,
});
