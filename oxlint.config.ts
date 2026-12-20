import { compose } from '@bastidood/oxlint-config';
import { CORE } from '@bastidood/oxlint-config/core';
import { JSX_A11Y } from '@bastidood/oxlint-config/jsx-a11y';
import { NODE } from '@bastidood/oxlint-config/node';
import { VITEST } from '@bastidood/oxlint-config/vitest';
import { defineConfig } from 'oxlint';

export default defineConfig({
	extends: [compose(CORE, NODE, VITEST, JSX_A11Y)],
	options: { respectEslintDisableDirectives: false },
	rules: {
		// A refinement checks a value that the schema already parsed. A transform parses it once into what the code needs.
		'no-restricted-properties': [
			'error',
			{
				property: 'refine',
				message: 'Parse, do not validate: use a `transform` that reports its issues.',
			},
			{
				property: 'superRefine',
				message: 'Parse, do not validate: use a `transform` that reports its issues.',
			},
		],
	},
	overrides: [
		{
			// Node runs the hooks of `registerHooks` synchronously. The hook therefore compiles synchronously.
			files: ['packages/reporter-html/src/render/compile/hooks.ts'],
			rules: { 'node/no-sync': 'off' },
		},
	],
});
