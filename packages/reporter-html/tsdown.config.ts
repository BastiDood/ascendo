import { defineConfig } from 'tsdown';

export default defineConfig({
	entry: { index: 'src/index.ts' },
	dts: true,
	// The hook compiles the components as Node loads them, so the package ships their sources.
	copy: ['src/html'],
	// The compilers are native binaries, which only work as installed dependencies.
	deps: { onlyBundle: [], neverBundle: [/^\.\/html\//v] },
});
