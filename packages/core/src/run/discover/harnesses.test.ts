import type { Except } from 'type-fest';
import { describe, expect, test } from 'vitest';

import type { Harness } from '#adapter/harness.ts';

import {
	checkHarnessIds,
	selectHarnesses,
	DuplicateHarnessError,
	judgesOf,
	UnknownHarnessError,
} from './harnesses.ts';
import { ConfigModule } from './parse.ts';

describe('suite defaults', () => {
	const harness = harnessOf('stub');

	test('distinguishes an empty Server Set from an omitted selection', () => {
		expect.assertions(2);
		const { default: all } = ConfigModule.parse({ default: { harness } });
		const { default: none } = ConfigModule.parse({ default: { harness, servers: [] } });

		expect(all.servers).toBeUndefined();
		expect(none.servers).toStrictEqual([]);
	});
});

describe(checkHarnessIds, () => {
	test('rejects two harnesses with one ID', () => {
		expect.assertions(2);

		expect(() => checkHarnessIds([harnessOf('claude'), harnessOf('codex')])).not.toThrow();
		expect(() => checkHarnessIds([harnessOf('claude'), harnessOf('claude')])).toThrow(
			DuplicateHarnessError,
		);
	});
});

describe(selectHarnesses, () => {
	test('selects every configured Harness unless the Case restricts the list', () => {
		expect.assertions(2);
		const ids = new Set(['claude', 'codex']);
		expect([...selectHarnesses('Case a', void 0, ids)]).toStrictEqual(['claude', 'codex']);
		expect([...selectHarnesses('Case a', ['codex'], ids)]).toStrictEqual(['codex']);
	});

	test('rejects a harness that the suite does not run', () => {
		expect.assertions(1);

		expect(() => selectHarnesses('Case a', ['codex'], new Set(['claude']))).toThrow(
			UnknownHarnessError,
		);
	});
});

describe(judgesOf, () => {
	test('gives each judge harness once, the harness itself where it names none', () => {
		expect.assertions(1);

		const opus = harnessOf('opus');
		const judges = judgesOf([
			{ ...harnessOf('claude'), judge: opus },
			{ ...harnessOf('codex'), judge: opus },
			harnessOf('solo'),
		]);

		expect(judges.map(({ id }) => id)).toStrictEqual(['opus', 'solo']);
	});
});

const STUB = {
	runtime: 'stub',
	settings: {},
	overrides: { '~standard': { version: 1, vendor: 'stub', validate: () => ({ value: {} }) } },
	version: async () => await Promise.resolve('1.0.0'),
	scope: () => ({ excerpts: [], executes: false, roots: [] }),
	start() {
		throw new TypeError('No session starts in this test.');
	},
} satisfies Except<Harness, 'id'>;

/** A stub harness is a plain object because `Harness` is plain data that `+config.ts` passes. */
// oxlint-disable-next-line slopstopper/prefer-class-over-factory
function harnessOf(id: string) {
	return { ...STUB, id } satisfies Harness;
}
