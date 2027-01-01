import { describe, expect, test } from 'vitest';

import { ConditionGraders, PIN_VERSION, Pin, type PinInputs } from '#pin/file.ts';

import { comparePin, type ComparedReport } from './compare.ts';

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
	dependencies: {},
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
/** Enough Cases for a Verdict from one Attempt. */
const CASES = Array.from({ length: 12 }, (_, index) => String(index));

test.for(['baseline', 'plugin'] as const)('bounds the %s tally by Counted Runs', condition => {
	expect.assertions(5);

	const entry = {
		id: 'checkout',
		definition: 'same',
		baseline: TALLY,
		plugin: TALLY,
		observed: NOTHING,
		sessions: [],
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
		sessions: [],
	};
	const pin = pinWith([entry, { ...entry, definition: 'edited' }]);

	expect(() => Pin.parse(pin)).toThrow('Duplicate Case ID: `checkout`.');
});

describe(comparePin, () => {
	test('compares only the Runs that did not end with a pinned Session', () => {
		expect.assertions(2);
		const pinned = CASES.map(id => entryOf(id, { sessions: [`${id}-1`] }));
		const definitions = Object.fromEntries(CASES.map(id => [id, 'same']));
		const reused = CASES.map(id => runOf(id, 1, 1));
		const { plugin: nothing } = comparePin(pinWith(pinned), reportOf(definitions, reused));
		expect(nothing).toMatchObject([{ cases: 0, attempts: 0, excluded: CASES }]);

		// A new Session fails in every other Case.
		const fresh = CASES.slice(1).map(id => runOf(id, 2, 0));
		const { plugin } = comparePin(
			pinWith(pinned),
			reportOf(definitions, [...reused, ...fresh]),
		);
		expect(plugin).toMatchObject([
			{ cases: CASES.length - 1, attempts: 1, excluded: ['0'], verdict: 'REGRESSED' },
		]);
	});

	test('a gain must beat the upper bound of the pinned score', () => {
		expect.assertions(2);
		const definitions = Object.fromEntries(CASES.map(id => [id, 'same']));
		const report = reportOf(
			definitions,
			CASES.map(id => runOf(id, 1, 1)),
		);
		const pin = pinWith(
			CASES.map(id => entryOf(id, { plugin: { runs: 3, total: 0, totalUpper: 3 } })),
		);
		const { plugin: uncertain } = comparePin(pin, report);
		expect(uncertain[0]?.verdict).toBe('INCONCLUSIVE');
		const known = pinWith(CASES.map(id => entryOf(id, { plugin: { runs: 3, total: 0 } })));
		const { plugin: exact } = comparePin(known, report);
		expect(exact[0]?.verdict).toBe('IMPROVED');
	});

	test('a new reply after a pinned one is a new Run of its Case alone', () => {
		expect.assertions(1);
		const conversations = CASES.map(id => ({ ask: `${id}-ask`, yes: `${id}-yes` }));
		const pinned = conversations.flatMap(({ ask, yes }) => [
			entryOf(ask, { sessions: [`${ask}-1`] }),
			entryOf(yes, { sessions: [`${ask}-1`, `${yes}-1`] }),
		]);
		const definitions = Object.fromEntries(pinned.map(({ id }) => [id, 'same']));
		const runs = conversations.flatMap(({ ask, yes }) => [
			runOf(ask, 1, 1),
			{ ...runOf(yes, 2, 0), messages: [{ id: `${ask}-1` }, { id: `${yes}-2` }] } as const,
		]);
		const { plugin } = comparePin(pinWith(pinned), reportOf(definitions, runs));
		expect(plugin).toMatchObject([
			{
				cases: CASES.length,
				excluded: conversations.map(({ ask }) => ask),
				verdict: 'REGRESSED',
			},
		]);
	});

	test('a Case with few new Runs is left out instead of the new Runs of the others', () => {
		expect.assertions(1);
		const definitions = { a: 'same', b: 'same', late: 'same' };
		const runs = ['a', 'b'].flatMap(id =>
			Array.from({ length: 3 }, (_, index) => runOf(id, index + 1, 0)),
		);
		const { plugin } = comparePin(
			pinWith(Object.keys(definitions).map(id => entryOf(id))),
			reportOf(definitions, [...runs, runOf('late', 1, 1)]),
		);
		expect(plugin).toMatchObject([{ cases: 2, attempts: 3, excluded: ['late'] }]);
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
				sessions: [],
				graders,
			})),
		);

		const { graders: matched } = comparePin(pin, reportOf({ same: 'old', edited: 'new' }));
		expect(matched).toStrictEqual({ same: graders });
	});

	test('has nothing to say about what the Pin never measured', () => {
		expect.assertions(2);
		const unmeasured = { total: 0, runs: 0 };
		const pin = pinWith([
			{ ...entryOf('a'), baseline: unmeasured },
			{ ...entryOf('b'), baseline: unmeasured, plugin: unmeasured },
		]);
		const { baseline, plugin } = comparePin(
			pin,
			reportOf({ a: 'same', b: 'same' }, [runOf('a', 1, 1), runOf('b', 1, 1)]),
		);
		expect(baseline).toStrictEqual([]);
		expect(plugin).toMatchObject([{ cases: 1, excluded: [] }]);
	});

	test('judges only the cases whose definition matches the pin', () => {
		expect.assertions(3);
		const pin = pinWith([entryOf('same'), entryOf('edited')]);
		const runs = ['same', 'edited', 'new'].map(id => runOf(id, 1, 1));
		const { changed, plugin, cases } = comparePin(
			pin,
			reportOf({ same: 'same', edited: 'other', new: 'new' }, runs),
		);
		expect(changed).toStrictEqual(['edited', 'new']);
		expect(cases).toStrictEqual({ same: { ...TALLY, fresh: { baseline: 0, plugin: 1 } } });
		expect(plugin.map(({ cases }) => cases)).toStrictEqual([1]);
	});

	test('names only the inputs that differ from the pin and no versions that it cannot compare', () => {
		expect.assertions(1);

		const { changes } = comparePin(pinWith([]), {
			cases: [],
			runs: [],
			isJudged: true,
			inputs: {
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
		});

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

/** Every Case of the definitions is a Target of its own. */
function reportOf(digests: Readonly<Record<string, string>>, runs: ComparedReport['runs'] = []) {
	const ids = Object.keys(digests);
	return {
		inputs: {
			...INPUTS,
			definitions: Object.fromEntries(
				Object.entries(digests).map(([id, digest]) => [
					id,
					{ digest, plugins: [], shared: [] },
				]),
			),
		},
		cases: ids.map(id => ({ id, root: id, role: 'target' as const })),
		runs,
		isJudged: true,
	} satisfies ComparedReport;
}

function entryOf(
	id: string,
	{
		sessions = [],
		plugin = TALLY,
	}: {
		readonly sessions?: readonly string[];
		readonly plugin?: Pin['cases'][number]['plugin'];
	} = {},
) {
	return {
		id,
		definition: 'same',
		baseline: TALLY,
		plugin,
		observed: NOTHING,
		sessions,
	} satisfies Pin['cases'][number];
}

/** A Plugin Run with one Session of its own. */
function runOf(id: string, attempt: number, score: number) {
	return {
		case: id,
		condition: 'plugin',
		attempt,
		status: 'completed',
		score,
		messages: [{ id: `${id}-${attempt}` }],
	} as const;
}
