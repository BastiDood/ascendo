import { assert, describe, expect, test } from 'vitest';

import { MissingAdapterError } from './adapters.ts';
import { WorldModule } from './parse/index.ts';
import { ExcludedServerError, resolveWorld, ViewRowsError, WorldReferenceError } from './worlds.ts';

const ISSUES = { kind: 'table' };
const SEARCH = { kind: 'view' };

const database = {
	seederOf(value: unknown) {
		if (value === ISSUES) return seedIssues;
	},
};

const tracker = {
	id: 'tracker',
	schema: new Map([
		['issues', ISSUES],
		['search', SEARCH],
	]),
	tools: [{ name: 'get_issue' }],
};
const MAIL = { id: 'mail', schema: new Map<string, unknown>(), tools: [] };

const ALL = { suite: [tracker, MAIL], set: [tracker, MAIL] };
const TRACKER = { suite: [tracker], set: [tracker] };

describe(resolveWorld, () => {
	test('starts every server and seeds only what the world lists', () => {
		expect.assertions(3);

		const [trackerStart, mailStart] = resolveWorld(
			'Case a',
			worldOf({ tracker: { rows: { issues: [{ id: 1, title: 'Crash' }] } } }),
			ALL,
			database,
		);

		assert(typeof trackerStart !== 'undefined');

		expect(trackerStart.inserts).toStrictEqual([
			{ seed: seedIssues, rows: [{ id: 1, title: 'Crash' }] },
		]);

		assert(typeof mailStart !== 'undefined');

		expect(mailStart.server).toBe(MAIL);
		expect(mailStart.inserts).toStrictEqual([]);
	});

	test('gives no faults to a tool that is named like an inherited property', () => {
		expect.assertions(1);

		const server = {
			id: 'build',
			schema: new Map<string, unknown>(),
			tools: [{ name: 'constructor' }],
		};
		const [start] = resolveWorld(
			'Case a',
			worldOf({}),
			{ suite: [server], set: [server] },
			database,
		);
		expect(start?.tools).toStrictEqual([{ tool: { name: 'constructor' }, faults: [] }]);
	});

	test('starts only the servers of the set', () => {
		expect.assertions(1);

		const starts = resolveWorld(
			'Case a',
			worldOf({}),
			{ suite: [tracker, MAIL], set: [MAIL] },
			database,
		);

		expect(starts.map(({ server }) => server)).toStrictEqual([MAIL]);
	});

	test('rejects a world that seeds a server outside the set', () => {
		expect.assertions(1);

		expect(() =>
			resolveWorld(
				'Case a',
				worldOf({ tracker: { faults: { get_issue: [] } } }),
				{ suite: [tracker, MAIL], set: [MAIL] },
				database,
			),
		).toThrow(new ExcludedServerError('Case a', 'tracker'));
	});

	test('rejects an unknown server, tool, or table', () => {
		expect.assertions(3);

		expect(() => resolveWorld('Case a', worldOf({ calendar: {} }), TRACKER, database)).toThrow(
			WorldReferenceError,
		);
		expect(() =>
			resolveWorld(
				'Case a',
				worldOf({ tracker: { faults: { delete_issue: [] } } }),
				TRACKER,
				database,
			),
		).toThrow(WorldReferenceError);
		expect(() =>
			resolveWorld(
				'Case a',
				worldOf({ tracker: { rows: { labels: [] } } }),
				TRACKER,
				database,
			),
		).toThrow(WorldReferenceError);
	});

	test('rejects an unknown table with the name of an inherited property', () => {
		expect.assertions(1);

		const world = worldOf({ tracker: { rows: { constructor: [] } } });
		expect(() => resolveWorld('Case a', world, TRACKER, database)).toThrow(WorldReferenceError);
	});

	test('rejects rows for a view, which cannot take them', () => {
		expect.assertions(1);

		expect(() =>
			resolveWorld(
				'Case a',
				worldOf({ tracker: { rows: { search: [{ id: 1 }] } } }),
				TRACKER,
				database,
			),
		).toThrow(new ViewRowsError({ owner: 'Case a', server: 'tracker', view: 'search' }));
	});

	test('rejects rows without a database adapter, which alone inserts them', () => {
		expect.assertions(1);

		expect(() =>
			resolveWorld(
				'Case a',
				worldOf({ tracker: { rows: { issues: [{ id: 1 }] } } }),
				TRACKER,
			),
		).toThrow(MissingAdapterError);
	});
});

/** The World as its file exports it. */
function worldOf(world: unknown) {
	const { default: parsed } = WorldModule.parse({ default: world });
	return parsed;
}

function seedIssues() {
	throw new TypeError('Discovery inserts no rows.');
}
