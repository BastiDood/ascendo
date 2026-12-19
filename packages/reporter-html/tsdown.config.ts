import { defineConfig } from 'tsdown';

export default defineConfig({
	failOnWarn: true,
	suppressWarnings: 'tsrs support is highly experimental',
	dts: { generator: 'tsrs' },
	exports: { devExports: true },
	// The hook compiles the components as Node loads them. The package therefore ships their sources.
	// The compilers are native binaries, which only work as installed dependencies.
	deps: { onlyBundle: [], neverBundle: id => id.startsWith('#html/') },
});
