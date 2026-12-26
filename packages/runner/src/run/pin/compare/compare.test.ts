import { commandOutcome } from '@ascendo/reporter';
import { assert, describe, expect, test } from 'vitest';

import { ConditionGraders, PIN_VERSION, Pin, type PinInputs } from '#run/pin/file.ts';
import { caseEnforcement } from '#run/report/comparisons.ts';

import { comparePin, type ReportCase } from './compare.ts';

test('rejects a duplicate Grader ID within a Condition', () => {
	expect.assertions(1);

	const sample = { id: 'check', runs: 1, passes: 1, total: 1 };

	expect(() => ConditionGraders.parse([sample, { ...sample, passes: 0 }])).toThrow(
		'Duplicate Grader ID: `check`.',
	);
});

const SETTINGS = { harness: 'claude', runtime: 'claude', settings: { model: 'opus' } };

const PLUGIN = {
	full: 'digest',
	surface: 'surface',
	scope: 'scope',
	opaque: false,
	excerpts: {},
};

const INPUTS = {
	versions: {
		baseline: { run: ['1.0.0'], judge: ['4.0.0'] },
		plugin: { run: ['1.0.0', '1.1.0'], judge: [] },
	},
	plugins: { p: PLUGIN },
	run: SETTINGS,
	definitions: {},
	observed: {},
} satisfies PinInputs;

const TALLY = { runs: 3, total: 3 };

const NOTHING = { baseline: {}, plugin: {} };

test.for(['baseline', 'plugin'] as const)('bounds the %s tally by Counted Runs', condition => {
	expect.assertions(5);

	const entry = {
		id: 'checkout',
		definition: 'same',
		baseline: TALLY,
		plugin: TALLY,
		observed: NOTHING,
	};

	for (const tally of [
		{ runs: 3, total: 6 },
		{ runs: 1.5, total: 1 },
		{ runs: -1, total: 0 },
		{ runs: 1, total: -1 },
	]) {
		const pin = pinWith([{ ...entry, [condition]: tally }]);
		expect(() => Pin.parse(pin)).toThrow(condition);
	}

	const empty = pinWith([{ ...entry, [condition]: { runs: 0, total: 0 } }]);
	expect(Pin.parse(empty)).toStrictEqual(empty);
});

test('rejects conflicting copies of a Case in a Pin', () => {
	expect.assertions(1);

	const entry = {
		id: 'checkout',
		definition: 'original',
		baseline: TALLY,
		plugin: TALLY,
		observed: NOTHING,
	};
	const pin = pinWith([entry, { ...entry, definition: 'edited' }]);

	expect(() => Pin.parse(pin)).toThrow('Duplicate Case ID: `checkout`.');
});

describe(comparePin, () => {
	test('blocks 17 breaches among 529 Cases even when the Role sustains its Pin', () => {
		expect.assertions(3);
		const scores = [
			...Array.from({ length: 17 }, () => 0),
			...Array.from({ length: 512 }, () => 1),
		];
		const pinned = scores.map((_, index) => ({
			id: String(index),
			definition: 'same',
			baseline: TALLY,
			plugin: TALLY,
			observed: NOTHING,
		}));

		const maxFailureRate = { failures: 1, per: 3 };
		const cases = scores.map((score, index) => {
			const id = String(index);
			const runs = [1, 2, 3].map(attempt => ({
				case: id,
				condition: 'plugin' as const,
				attempt,
				status: 'completed' as const,
				graders: [
					{
						kind: 'check' as const,
						id: 'check.ts',
						value: score,
						zeroOnFailure: false,
						weight: 1,
						score,
						reused: true,
					},
				],
			}));
			return {
				id,
				role: 'target' as const,
				baseline: { summary: TALLY },
				plugin: { summary: { total: score * runs.length, runs: runs.length } },
				enforcement: caseEnforcement(
					[
						{
							grader: 'check.ts',
							source: '+config.ts',
							policy: 'maxFailureRate',
							limit: maxFailureRate,
						},
					],
					runs,
					{ id, requirements: [] },
				),
			};
		});

		const pin = comparePin(
			pinWith(pinned),
			inputsWith(Object.fromEntries(cases.map(({ id }) => [id, 'same']))),
			cases,
		);
		expect(pin.plugin).toMatchObject([{ cases: 529, verdict: 'SUSTAINED' }]);

		const {
			reason,
			details: [detail],
		} = commandOutcome([{ harness: 'test', report: { cases, pin } }]);

		assert(typeof detail !== 'undefined');

		expect(reason).toBe('failed');

		expect(detail.failed).toBe(17);
	});

	test('exposes Grader tallies only for matching Case definitions', () => {
		expect.assertions(1);

		const graders = { baseline: [], plugin: [{ id: 'check', runs: 3, total: 2, passes: 2 }] };
		const pin = pinWith(
			['same', 'edited'].map(id => ({
				id,
				definition: 'old',
				plugin: TALLY,
				baseline: TALLY,
				observed: NOTHING,
				graders,
			})),
		);

		const { graders: matched } = comparePin(pin, inputsWith({ same: 'old', edited: 'new' }), [
			current('same'),
			current('edited'),
		]);

		expect(matched).toStrictEqual({ same: graders });
	});

	test('leaves out a pinned Case without a counted Run', () => {
		expect.assertions(1);
		const cases = ['a', 'b'].map(id => current(id));
		const pin = pinWith([
			{ id: 'a', definition: 'a', baseline: TALLY, plugin: TALLY, observed: NOTHING },
			{
				id: 'b',
				definition: 'b',
				baseline: TALLY,
				plugin: { total: 0, runs: 0 },
				observed: NOTHING,
			},
		]);
		const { baseline, plugin } = comparePin(pin, inputsWith({ a: 'a', b: 'b' }), cases);
		expect([baseline, plugin]).toMatchObject([
			[{ cases: 2, excluded: [] }],
			[{ cases: 1, excluded: ['b'] }],
		]);
	});

	test('judges only the cases whose definition matches the pin', () => {
		expect.assertions(3);

		const pin = pinWith([
			{ id: 'same', definition: 'a', plugin: TALLY, baseline: TALLY, observed: NOTHING },
			{ id: 'edited', definition: 'b', plugin: TALLY, baseline: TALLY, observed: NOTHING },
		]);
		const { changed, plugin, cases } = comparePin(
			pin,
			inputsWith({ same: 'a', edited: 'b2', new: 'c' }),
			[current('same'), current('edited'), current('new')],
		);

		expect(changed).toStrictEqual(['edited', 'new']);
		expect(cases).toStrictEqual({ same: TALLY });
		expect(plugin.map(({ cases }) => cases)).toStrictEqual([1]);
	});

	test('names only the inputs that differ from the pin and no versions that it cannot compare', () => {
		expect.assertions(1);

		const { changes } = comparePin(
			pinWith([]),
			{
				...INPUTS,
				versions: {
					baseline: { run: ['1.0.0', '1.1.0'], judge: ['5.0.0'] },
					plugin: { run: ['1.1.0'], judge: ['5.0.0'] },
				},
				plugins: { p: PLUGIN, q: { ...PLUGIN, full: 'added' } },
				run: {
					harness: 'claude',
					runtime: 'codex',
					settings: { model: 'sonnet', effort: 'high', allowedDomains: null },
				},
			},
			[],
		);

		expect(changes).toStrictEqual([
			{
				input: 'versions',
				condition: 'baseline',
				part: 'run',
				from: ['1.0.0'],
				to: ['1.0.0', '1.1.0'],
			},
			{
				input: 'versions',
				condition: 'baseline',
				part: 'judge',
				from: ['4.0.0'],
				to: ['5.0.0'],
			},
			{ input: 'plugin', name: 'q' },
			{ input: 'setting', key: 'runtime', from: 'claude', to: 'codex' },
			{ input: 'setting', key: 'allowedDomains', to: null },
			{ input: 'setting', key: 'effort', to: 'high' },
			{ input: 'setting', key: 'model', from: 'opus', to: 'sonnet' },
		]);
	});
});

function pinWith(cases: Pin['cases']) {
	return {
		version: PIN_VERSION,
		report: 'pinned',
		startedAt: '2026-11-20T00:00:00Z',
		versions: INPUTS.versions,
		plugins: { p: PLUGIN.full },
		run: SETTINGS,
		cases,
	} satisfies Pin;
}

function inputsWith(digests: Readonly<Record<string, string>>) {
	return {
		...INPUTS,
		definitions: Object.fromEntries(
			Object.entries(digests).map(([id, digest]) => [
				id,
				{ digest, plugins: [], shared: [] },
			]),
		),
	} satisfies PinInputs;
}

function current(id: string) {
	return {
		id,
		role: 'target',
		baseline: { summary: TALLY },
		plugin: { summary: TALLY },
	} satisfies ReportCase;
}
