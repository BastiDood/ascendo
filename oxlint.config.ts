import { compose } from '@bastidood/oxlint-config';
import { CORE } from '@bastidood/oxlint-config/core';
import { JSX_A11Y } from '@bastidood/oxlint-config/jsx-a11y';
import { NODE } from '@bastidood/oxlint-config/node';
import { VITEST } from '@bastidood/oxlint-config/vitest';
import { defineConfig } from 'oxlint';

export default defineConfig({
	extends: [compose(CORE, NODE, VITEST, JSX_A11Y)],
	options: { respectEslintDisableDirectives: false },
	overrides: [
		{
			// Node runs the hooks of `registerHooks` synchronously. The hook therefore compiles synchronously.
			files: ['packages/reporter-html/src/hooks.ts'],
			rules: { 'node/no-sync': 'off' },
		},
	],
});
