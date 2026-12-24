import { expect, test } from 'vitest';

import { reportFilesOf, uniqueMatch } from './report.ts';

const NO_REPORT = /No report/v;

const AMBIGUOUS = /Ambiguous/v;

test('report lookup keeps all matches for a prefix in chronological order from newest', () => {
	expect.assertions(1);
	const first = 'ab'.repeat(16);
	const second = 'ac'.repeat(16);
	const names = [
		`2026-01-01T000000Z-full-${first}.json`,
		`2026-01-02T000000Z-lite-${second}.json`,
		`2026-01-03T000000Z-full-${'ba'.repeat(16)}.json`,
	];
	expect(reportFilesOf('reports', names, 'a').map(({ id }) => id)).toStrictEqual([second, first]);
});

test('local reports sort by start time across different precisions and Modes', () => {
	expect.assertions(1);
	const id = 'b'.repeat(32);
	const names = [
		`2026-01-01T000000Z-full-${id}.json`,
		`2026-01-01T000000.000001Z-lite-${id}.json`,
		`2026-01-01T000000.1Z-full-${id}.json`,
		`2026-01-01T000000Z-full-${id}.json.tmp`,
		`2026-02-30T000000Z-full-${id}.json`,
		'2026-01-01T000000Z-full-abc.json',
	];
	const files = reportFilesOf('reports', names);
	expect(files.map(({ startedAt }) => startedAt)).toStrictEqual([
		'2026-01-01T00:00:00.1Z',
		'2026-01-01T00:00:00.000001Z',
		'2026-01-01T00:00:00Z',
	]);
});

test('a report ID prefix resolves only to its one match', () => {
	expect.assertions(3);
	const first = 'ab'.repeat(16);
	const second = 'ac'.repeat(16);
	const names = [
		`2026-01-01T000000Z-full-${first}.json`,
		`2026-01-02T000000Z-lite-${second}.json`,
	];
	const { id } = uniqueMatch('ab', reportFilesOf('reports', names, 'ab'));
	expect(id).toBe(first);
	expect(() => uniqueMatch('a', reportFilesOf('reports', names, 'a'))).toThrow(AMBIGUOUS);
	expect(() => uniqueMatch('f', reportFilesOf('reports', names, 'f'))).toThrow(NO_REPORT);
});
