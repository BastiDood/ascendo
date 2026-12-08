import { describe, expect, test } from 'vitest';

import { REPORT_VERSION } from '#run/version.ts';

import {
	pickFile,
	pinnableOf,
	pinnableReports,
	PinSourceError,
	reportFilesOf,
	type FullSource,
	type ReportFile,
} from './source.ts';

const SETTINGS = { harness: 'claude', settings: { model: 'opus' } };

const OLD = `aa${'0'.repeat(30)}`;
const NEW = `ab${'0'.repeat(30)}`;
const LITE = `b1${'0'.repeat(30)}`;

const FILES = reportFilesOf([
	`2026-11-28T000000Z-full-${OLD}.json`,
	'notes.txt',
	`2026-11-29T000000Z-lite-${LITE}.json`,
	`2026-11-29T120000Z-full-${NEW}.json`,
]);

describe(reportFilesOf, () => {
	test('keeps only report files, newest first', () => {
		expect.assertions(1);

		expect(FILES.map(({ mode, id }) => [mode, id])).toStrictEqual([
			['full', NEW],
			['lite', LITE],
			['full', OLD],
		]);
	});
});

describe(pickFile, () => {
	test('matches a unique prefix without regard to case', () => {
		expect.assertions(1);

		expect(pickFile(FILES, 'AB')).toStrictEqual(FILES[0]);
	});

	test('rejects an unknown prefix, an ambiguous one, and a lite report unread', () => {
		expect.assertions(3);

		expect(pickFile(FILES, 'ff')).toStrictEqual({ reason: 'unknown', prefix: 'ff' });
		expect(pickFile(FILES, 'a')).toStrictEqual({
			reason: 'ambiguous',
			prefix: 'a',
			matches: [NEW, OLD],
		});
		expect(pickFile(FILES, 'b1')).toStrictEqual({ reason: 'lite', prefix: 'b1' });
	});
});

describe(pinnableReports, () => {
	test('skips a stopped or unreadable newest report and reads no further than it needs', async () => {
		expect.assertions(2);

		const files = ['c', 'b', 'a', 'z'].map(
			id => ({ name: id, mode: 'full', id }) satisfies ReportFile,
		);
		// `b` is unreadable, so the reader gives none for it.
		const reports = new Map<string, FullSource>([
			['c', { ...fullReport('c'), stopped: { reason: 'interrupt' } }],
			['a', fullReport('a')],
			['z', fullReport('z')],
		]);
		const read: string[] = [];

		const found = await pinnableReports(files, 1, async name => {
			read.push(name);
			return await Promise.resolve(reports.get(name));
		});

		expect(found.map(({ id }) => id)).toStrictEqual(['a']);
		expect(read).toStrictEqual(['c', 'b', 'a']);
	});
});

describe(pinnableOf, () => {
	test('pins only a complete full report of the whole suite and of this version', () => {
		expect.assertions(4);

		const full = fullReport(NEW);

		expect(pinnableOf(full)).toBe(full);
		expect(pinnableOf({ ...full, stopped: { reason: 'interrupt' } })).toBe('stopped');
		expect(pinnableOf({ ...full, globs: ['tracker'] })).toBe('subset');
		expect(pinnableOf(void 0)).toBe('unreadable');
	});
});

describe(PinSourceError, () => {
	test('gives the rejection of each harness, with the short IDs of its reports that could be pinned', () => {
		expect.assertions(1);

		const { message } = new PinSourceError([
			{
				harness: 'claude',
				rejection: { reason: 'unknown', prefix: 'ff' },
				recent: [fullReport(NEW)],
			},
			{ harness: 'codex', rejection: { reason: 'lite', prefix: 'ff' }, recent: [] },
		]);

		expect(message).toBe(
			[
				'claude: No report ID starts with ff.',
				'The newest complete full reports of the whole suite:',
				'  ab000000  2026-11-29T00:00:00Z  targets IMPROVED',
				'codex: Report ff is a lite report, which runs only the first wave. Only a full report can be pinned.',
			].join('\n'),
		);
	});
});

function fullReport(id: string) {
	return {
		version: REPORT_VERSION,
		mode: 'full',
		id,
		startedAt: '2026-11-29T00:00:00Z',
		globs: [],
		inputs: {
			versions: {
				baseline: { run: ['1.0.0'], judge: [] },
				plugin: { run: ['1.0.0'], judge: [] },
			},
			plugins: {},
			run: SETTINGS,
			definitions: {},
			observed: {},
		},
		cases: [],
		verdicts: [{ role: 'target', verdict: 'IMPROVED' }],
	} satisfies FullSource;
}
