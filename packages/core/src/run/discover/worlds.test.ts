import { describe, expect, test } from 'vitest';

import { MissingAdapterError } from './adapters.ts';
import { resolveWorld, ViewRowsError, WorldReferenceError } from './worlds.ts';

const issues = { kind: 'table' };
const search = { kind: 'view' };

const database = { isTable: (value: unknown) => value === issues };

const tracker = { id: 'tracker', schema: { issues, search }, tools: [{ name: 'get_issue' }] };
const mail = { id: 'mail', schema: {}, tools: [] };

describe(resolveWorld, () => {
	test('starts every server, and seeds only what the world lists', () => {
		expect.assertions(3);

		const [trackerStart, mailStart] = resolveWorld(
			'Case a',
			{ tracker: { rows: { issues: [{ id: 1, title: 'Crash' }] } } },
			[tracker, mail],
			database,
		);

		expect(trackerStart?.inserts).toStrictEqual([
			{ table: 'issues', rows: [{ id: 1, title: 'Crash' }] },
		]);
		expect(mailStart?.server).toBe(mail);
		expect(mailStart?.inserts).toStrictEqual([]);
	});

	test('rejects an unknown server, tool, or table', () => {
		expect.assertions(3);

		expect(() => resolveWorld('Case a', { calendar: {} }, [tracker], database)).toThrow(
			WorldReferenceError,
		);
		expect(() =>
			resolveWorld(
				'Case a',
				{ tracker: { faults: { delete_issue: [] } } },
				[tracker],
				database,
			),
		).toThrow(WorldReferenceError);
		expect(() =>
			resolveWorld('Case a', { tracker: { rows: { labels: [] } } }, [tracker], database),
		).toThrow(WorldReferenceError);
	});

	test('rejects rows for a view, which cannot take them', () => {
		expect.assertions(1);

		expect(() =>
			resolveWorld(
				'Case a',
				{ tracker: { rows: { search: [{ id: 1 }] } } },
				[tracker],
				database,
			),
		).toThrow(new ViewRowsError({ owner: 'Case a', server: 'tracker', view: 'search' }));
	});

	test('rejects rows without a database adapter, which alone inserts them', () => {
		expect.assertions(1);

		expect(() =>
			resolveWorld(
				'Case a',
				{ tracker: { rows: { issues: [{ id: 1 }] } } },
				[tracker],
				void 0,
			),
		).toThrow(MissingAdapterError);
	});
});
