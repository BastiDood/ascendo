import { defineConfig } from 'tsdown';

export default defineConfig({
	entry: {
		evidence: 'src/evidence.ts',
		files: 'src/files.ts',
		lines: 'src/lines.ts',
		mcp: 'src/mcp.ts',
		memo: 'src/memo.ts',
		order: 'src/order.ts',
		paths: 'src/paths.ts',
		plugin: 'src/plugin/index.ts',
		recording: 'src/recording/index.ts',
		redact: 'src/redact.ts',
		settle: 'src/settle.ts',
		version: 'src/version.ts',
	},
	failOnWarn: true,
	suppressWarnings: 'tsrs support is highly experimental',
	dts: { generator: 'tsrs' },
	exports: { devExports: true },
});
