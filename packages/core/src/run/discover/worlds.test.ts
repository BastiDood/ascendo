import { integer, sqliteTable, sqliteView, text } from 'drizzle-orm/sqlite-core';
import { describe, expect, test } from 'vitest';

import { resolveWorld, ViewRowsError, WorldReferenceError } from './worlds.ts';

const issues = sqliteTable('issues', { id: integer().primaryKey(), title: text() });
const search = sqliteView('search', { id: integer() }).existing();

const tracker = { id: 'tracker', schema: { issues, search }, tools: [{ name: 'get_issue' }] };
const mail = { id: 'mail', schema: {}, tools: [] };

describe(resolveWorld, () => {
	test('starts every server, and seeds only what the world lists', () => {
		expect.assertions(3);

		const [trackerStart, mailStart] = resolveWorld(
			'Task a',
			{ tracker: { rows: { issues: [{ id: 1, title: 'Crash' }] } } },
			[tracker, mail],
		);

		expect(trackerStart?.inserts).toStrictEqual([
			{ table: issues, rows: [{ id: 1, title: 'Crash' }] },
		]);
		expect(mailStart?.server).toBe(mail);
		expect(mailStart?.inserts).toStrictEqual([]);
	});

	test('rejects an unknown server, tool, or table', () => {
		expect.assertions(3);

		expect(() => resolveWorld('Task a', { calendar: {} }, [tracker])).toThrow(
			WorldReferenceError,
		);
		expect(() =>
			resolveWorld('Task a', { tracker: { faults: { delete_issue: [] } } }, [tracker]),
		).toThrow(WorldReferenceError);
		expect(() =>
			resolveWorld('Task a', { tracker: { rows: { labels: [] } } }, [tracker]),
		).toThrow(WorldReferenceError);
	});

	test('rejects rows for a view, which cannot take them', () => {
		expect.assertions(1);

		expect(() =>
			resolveWorld('Task a', { tracker: { rows: { search: [{ id: 1 }] } } }, [tracker]),
		).toThrow(new ViewRowsError({ owner: 'Task a', server: 'tracker', view: 'search' }));
	});
});
