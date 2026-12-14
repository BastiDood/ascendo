import { describe, expect, test } from 'vitest';

import type { PlannedTurn } from '#run/plan/index.ts';

import { comparePin, type PinCase } from './compare.ts';
import { PIN_VERSION, type Pin, type PinInputs } from './file.ts';

const SETTINGS = { harness: 'claude', settings: { model: 'opus' } };

const PLUGIN = {
	full: 'digest',
	surface: 'surface',
	scope: 'scope',
	executes: false,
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

describe(comparePin, () => {
	test('counts only matched Recordings with completed Runs on both sides of each comparison', () => {
		expect.assertions(2);
		const empty = { total: 0, runs: 0 };
		const root: PlannedTurn = {};
		const pin = pinWith([
			{ id: 'a', definition: 'a', plugin: empty, baseline: TALLY, observed: NOTHING },
			{ id: 'b', definition: 'b', plugin: TALLY, baseline: TALLY, observed: NOTHING },
			{ id: 'c', definition: 'old', plugin: TALLY, baseline: TALLY, observed: NOTHING },
		]);
		const { baseline, plugin } = comparePin(
			pin,
			INPUTS,
			[current('a', 'a'), current('b', 'b'), current('c', 'new')],
			new Map([
				['a', root],
				['b', root],
				['c', root],
			]),
		);
		expect(baseline[0]?.recordings).toStrictEqual({ cases: 2, roots: 1, largest: 2 });
		expect(plugin[0]?.recordings).toStrictEqual({ cases: 1, roots: 1, largest: 1 });
	});

	test('judges only the cases whose definition matches the pin', () => {
		expect.assertions(3);

		const pin = pinWith([
			{ id: 'same', definition: 'a', plugin: TALLY, baseline: TALLY, observed: NOTHING },
			{ id: 'edited', definition: 'b', plugin: TALLY, baseline: TALLY, observed: NOTHING },
		]);
		const { changed, plugin, cases } = comparePin(pin, INPUTS, [
			current('same', 'a'),
			current('edited', 'b2'),
			current('new', 'c'),
		]);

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
				run: { harness: 'claude', settings: { model: 'sonnet', effort: 'high' } },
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
			{ input: 'setting', key: 'effort', from: null, to: 'high' },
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

function current(id: string, definition: string) {
	return { id, role: 'target', definition, baseline: TALLY, plugin: TALLY } satisfies PinCase;
}
