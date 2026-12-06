import { join } from 'node:path';

import { describe, expect, test } from 'vitest';

import { Store } from './store.ts';

const ROOT = join('project');
const generation = { chain: 'c'.repeat(64), number: 2 };

describe(Store, () => {
	test('lays out attempts and turns by chain key and generation', () => {
		expect.assertions(2);

		const store = new Store(ROOT, 'claude');
		const harness = join(ROOT, '.ascendo', 'store', 'claude');

		expect(store.attemptDirectory(generation, 3)).toBe(
			join(harness, 'sessions', generation.chain, '2', '3'),
		);
		expect(store.turnDirectory(generation)).toBe(join(harness, 'turns', generation.chain, '2'));
	});

	test('mirrors the store layout in the raw logs', () => {
		expect.assertions(1);

		const store = new Store(ROOT, 'claude');

		expect(store.rawLogOf(store.attemptDirectory(generation, 3))).toBe(
			join(
				ROOT,
				'.ascendo',
				'local',
				'logs',
				'claude',
				'sessions',
				generation.chain,
				'2',
				'3',
				'raw.jsonl',
			),
		);
	});
});
