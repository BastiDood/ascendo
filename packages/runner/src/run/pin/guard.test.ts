import { assert, describe, expect, test } from 'vitest';

import { unionOf } from '#run/generation.ts';

import type { CaseObservations } from './file.ts';
import { conflictOf } from './guard.ts';
import { observationsOf } from './observed.ts';

const TALLY = { runs: 3, total: 3 };

const SKILL_A = 'p:body:skills/a/SKILL.md';
const SKILL_B = 'p:body:skills/b/SKILL.md';

const P = {
	full: 'p1',
	surface: 'ps1',
	scope: 'pm1',
	executes: false,
	excerpts: { [SKILL_A]: 'a1', [SKILL_B]: 'b1' },
};
const Q = { full: 'q1', surface: 'qs1', scope: 'qm1', executes: false, excerpts: {} };

/** The pinned runs of case `a` loaded `p` and observed only skill A. */
const OBSERVED_A = {
	baseline: {},
	plugin: { p: { surface: 'ps1', scope: 'pm1', excerpts: { [SKILL_A]: 'a1' } } },
} satisfies CaseObservations;

describe(conflictOf, () => {
	test('ignores a removed Case whose ID names an inherited property', () => {
		expect.assertions(1);
		const pin = pinOf({ constructor: OBSERVED_A });
		expect(conflictOf(pin, { plugins: {}, definitions: {} })).toBeUndefined();
	});

	test('lets an edit of a file of a pinned plugin pass when no pinned run observed it', () => {
		expect.assertions(1);

		const conflict = conflictOf(pinOf({ a: OBSERVED_A }), {
			plugins: {
				p: { ...P, full: 'p2', excerpts: { [SKILL_A]: 'a1', [SKILL_B]: 'b2' } },
				q: Q,
			},
			definitions: { a: { digest: 'a2', plugins: ['p'], shared: [] } },
		});

		expect(conflict).toBeUndefined();
	});

	test('names the changed cases whose pinned runs observed an edited excerpt', () => {
		expect.assertions(1);

		const conflict = conflictOf(pinOf({ a: OBSERVED_A, b: OBSERVED_A, c: OBSERVED_A }), {
			plugins: {
				p: { ...P, full: 'p2', excerpts: { [SKILL_A]: 'a2', [SKILL_B]: 'b1' } },
				q: Q,
			},
			definitions: {
				a: { digest: 'a2', plugins: ['p'], shared: ['src/parse.ts'] },
				b: { digest: 'b1', plugins: ['p'], shared: ['src/other.ts'] },
			},
		});

		expect(conflict).toStrictEqual({
			report: 'pinned',
			cases: ['a'],
			plugins: ['p'],
			shared: ['src/parse.ts'],
		});
	});

	test.for([
		{
			change: 'the plugin that a run observed whole',
			observed: { 'p:*': 'p1' },
			current: { p: { ...P, full: 'p2' }, q: Q },
			plugins: ['p'],
		},
		{
			change: 'the surface',
			observed: {},
			current: { p: { ...P, surface: 'ps2' }, q: Q },
			plugins: ['p'],
		},
		{
			change: 'the scope',
			observed: {},
			current: { p: { ...P, scope: 'pm2' }, q: Q },
			plugins: ['p'],
		},
		{
			change: 'another plugin of the set, which now runs code',
			observed: {},
			current: { p: P, q: { ...Q, executes: true } },
			plugins: ['p', 'q'],
		},
		{
			change: 'the plugin source, which no longer has the plugin',
			observed: {},
			current: { q: Q },
			plugins: ['p'],
		},
	])(
		'names a changed case whose pinned runs depend on $change',
		({ observed, current, plugins }) => {
			expect.assertions(1);

			const pinned = {
				baseline: {},
				plugin: {
					p: { surface: 'ps1', scope: 'pm1', excerpts: observed },
					q: { surface: 'qs1', scope: 'qm1', excerpts: {} },
				},
			} satisfies CaseObservations;
			const conflict = conflictOf(pinOf({ a: pinned }), {
				plugins: current,
				definitions: { a: { digest: 'a2', plugins: ['p', 'q'], shared: [] } },
			});

			assert(typeof conflict !== 'undefined');

			expect(conflict.plugins).toStrictEqual(plugins);
		},
	);

	test('names a changed continuing case whose recorded turn observed an edited excerpt', () => {
		expect.assertions(1);

		// Turn T invoked skill A. Case C after T invoked nothing in its own session.
		const turn = { whole: [], excerpts: { [SKILL_A]: 'a1' } };
		const own = { whole: [], excerpts: {} };
		const observed = observationsOf(
			{ plugins: { p: P }, definitions: { c: { digest: 'c1', plugins: ['p'], shared: [] } } },
			[{ case: 'c', condition: 'plugin', observed: unionOf([own, turn]) }],
		);
		const conflict = conflictOf(pinOf(observed), {
			plugins: { p: { ...P, full: 'p2', excerpts: { [SKILL_A]: 'a2', [SKILL_B]: 'b1' } } },
			definitions: { c: { digest: 'c2', plugins: ['p'], shared: [] } },
		});

		assert(typeof conflict !== 'undefined');

		expect(conflict.cases).toStrictEqual(['c']);
	});

	test('ignores new cases, removed cases, and plugins that no pinned run loaded', () => {
		expect.assertions(1);

		const conflict = conflictOf(pinOf({ removed: OBSERVED_A, extended: OBSERVED_A }), {
			plugins: {
				p: P,
				q: Q,
				added: { full: 'x', surface: 'xs', scope: 'xm', executes: true, excerpts: {} },
			},
			definitions: {
				created: { digest: 'n1', plugins: ['p'], shared: [] },
				extended: { digest: 'e2', plugins: ['added', 'p'], shared: [] },
			},
		});

		expect(conflict).toBeUndefined();
	});
});

function pinOf(observed: Record<string, CaseObservations>) {
	return {
		report: 'pinned',
		cases: Object.entries(observed).map(([id, own]) => ({
			id,
			definition: `${id}1`,
			baseline: TALLY,
			plugin: TALLY,
			observed: own,
		})),
	};
}
