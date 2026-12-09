import { defineConfig } from 'tsdown';

export default defineConfig({
	failOnWarn: true,
	// TypeScript emits declarations through the deprecated `tsgo` CLI, which warns on every build.
	suppressWarnings: 'generator on TypeScript 7.0 is deprecated',
	dts: true,
	exports: { devExports: true },
	// The hook compiles the components as Node loads them. The package therefore ships their sources.
	// The compilers are native binaries, which only work as installed dependencies.
	deps: { onlyBundle: [], neverBundle: id => id.startsWith('#html/') },
});
