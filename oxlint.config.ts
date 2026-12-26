import { compose } from '@bastidood/oxlint-config';
import { CORE } from '@bastidood/oxlint-config/core';
import { JSX_A11Y } from '@bastidood/oxlint-config/jsx-a11y';
import { NODE } from '@bastidood/oxlint-config/node';
import { SOLID } from '@bastidood/oxlint-config/solid';
import { VITEST } from '@bastidood/oxlint-config/vitest';
import { ZOD } from '@bastidood/oxlint-config/zod';
import { defineConfig } from 'oxlint';

export default defineConfig({
	extends: [compose(CORE, NODE, VITEST, ZOD, SOLID, JSX_A11Y)],
	options: { respectEslintDisableDirectives: false },
	rules: {
		// A module re-exports a name that it also uses through its import.
		'unicorn/prefer-export-from': ['error', { checkUsedVariables: false }],
	},
	overrides: [
		{
			// Node runs the hooks of `registerHooks` synchronously. The hook therefore compiles synchronously.
			files: ['packages/reporter-html/src/render/compile/hooks.ts'],
			rules: { 'node/no-sync': 'off' },
		},
	],
});
