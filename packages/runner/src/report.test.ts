import { expect, test } from 'vitest';

import { reportFilesOf } from './report.ts';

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
