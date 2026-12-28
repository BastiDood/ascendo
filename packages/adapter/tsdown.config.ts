import { defineConfig } from 'tsdown';

export default defineConfig({
	entry: {
		dictionary: 'src/dictionary.ts',
		evidence: 'src/evidence.ts',
		files: 'src/files.ts',
		lines: 'src/lines/index.ts',
		locations: 'src/locations/index.ts',
		mcp: 'src/mcp.ts',
		memo: 'src/memo.ts',
		paths: 'src/paths.ts',
		plugin: 'src/plugin/index.ts',
		redact: 'src/redact.ts',
		settle: 'src/settle.ts',
		version: 'src/version.ts',
	},
	failOnWarn: true,
	suppressWarnings: 'tsrs support is experimental',
	dts: { generator: 'tsrs' },
	exports: { devExports: true },
});
