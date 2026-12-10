import { defineConfig } from 'tsdown';

export default defineConfig({
	failOnWarn: true,
	// TypeScript emits declarations through the deprecated `tsgo` CLI, which warns on every build.
	suppressWarnings: 'generator on TypeScript 7.0 is deprecated',
	dts: true,
	exports: { devExports: true },
});
