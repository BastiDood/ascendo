import { compose } from '@bastidood/oxfmt-config';
import { ASTRO } from '@bastidood/oxfmt-config/astro';
import { CORE } from '@bastidood/oxfmt-config/core';
import { defineConfig } from 'oxfmt';

export default defineConfig(
	compose(CORE, ASTRO, {
		ignorePatterns: [
			'.ascendo',
			'.astro',
			'.wrangler',
			'dist',
			'node_modules',
			'pnpm-lock.yaml',
		],
		overrides: [{ files: ['**/*.mdx'], options: { tabWidth: 2 } }],
		sortPackageJson: false,
	}),
);
