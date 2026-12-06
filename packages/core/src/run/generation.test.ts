import { describe, expect, test } from 'vitest';

import { chooseGeneration, generationsAmong } from './generation.ts';

describe(generationsAmong, () => {
	test('reads each positive integer name as a generation, and no staging directory', () => {
		expect.assertions(1);

		expect(generationsAmong(['2', '2.staging-0b5e', '12', '0', '01'])).toStrictEqual([2, 12]);
	});
});

describe(chooseGeneration, () => {
	test('starts a chain without a generation at 1, with or without `--force`', () => {
		expect.assertions(2);

		expect(chooseGeneration([], false)).toBe(1);
		expect(chooseGeneration([], true)).toBe(1);
	});

	test('reuses the highest stored generation, in any listing order', () => {
		expect.assertions(1);

		expect(chooseGeneration([2, 3, 1], false)).toBe(3);
	});

	test('starts the generation after the highest one with `--force`, past any gap', () => {
		expect.assertions(1);

		// A count of the generations would pick 3, which the store already holds.
		expect(chooseGeneration([1, 3], true)).toBe(4);
	});
});
