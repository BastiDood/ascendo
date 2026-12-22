import { describe, expect, test } from 'vitest';

import { flatten } from './flatten.ts';

describe(flatten, () => {
	test('gives each nested leaf a dotted path and keeps an array whole', () => {
		expect.assertions(1);

		const leaves = flatten({
			model: 'claude-opus-5-5',
			sandbox: { network: false, allow: ['git', 'pnpm'] },
			thinking: { budget: { tokens: 4000 } },
			effort: null,
		});

		expect(leaves.entries().toArray()).toStrictEqual([
			['model', 'claude-opus-5-5'],
			['sandbox.network', false],
			['sandbox.allow', ['git', 'pnpm']],
			['thinking.budget.tokens', 4000],
			['effort', null],
		]);
	});

	test('gives an empty object no leaves', () => {
		expect.assertions(1);

		const { size } = flatten({ sandbox: {} });
		expect(size).toBe(0);
	});
});
