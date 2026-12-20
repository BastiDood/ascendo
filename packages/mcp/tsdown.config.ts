import { defineConfig } from 'tsdown';

import { buildApp } from './src/report/app/build.ts';

export default defineConfig({
	entry: ['src/index.ts'],
	define: { APP_SCRIPT: JSON.stringify(await buildApp()) },
	deps: { neverBundle: ['rolldown'] },
	failOnWarn: true,
	suppressWarnings: 'tsrs support is highly experimental',
	dts: { generator: 'tsrs' },
	exports: { devExports: true },
});
