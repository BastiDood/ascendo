import { assert, describe, expect, test } from 'vitest';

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
	test('keeps report files in directory order', () => {
		expect.assertions(1);

		expect(FILES.map(({ mode, id }) => [mode, id])).toStrictEqual([
			['full', OLD],
			['lite', LITE],
			['full', NEW],
		]);
	});
});

describe(pickFile, () => {
	test('matches a unique prefix without regard to case', () => {
		expect.assertions(1);

		const latest = FILES.find(({ id }) => id === NEW);
		assert(typeof latest !== 'undefined');

		expect(pickFile(FILES, 'AB')).toStrictEqual(latest);
	});

	test('rejects an unknown prefix, an ambiguous one, and a lite report unread', () => {
		expect.assertions(3);

		expect(pickFile(FILES, 'ff')).toStrictEqual({ reason: 'unknown', prefix: 'ff' });
		expect(pickFile(FILES, 'a')).toStrictEqual({
			reason: 'ambiguous',
			prefix: 'a',
			matches: [OLD, NEW],
		});
		expect(pickFile(FILES, 'b1')).toStrictEqual({ reason: 'lite', prefix: 'b1' });
	});
});

describe(pinnableReports, () => {
	test('skips a stopped or unreadable newest report and reads no further than it needs', async () => {
		expect.assertions(2);

		const files = ['c', 'b', 'a', 'z'].map(
			id =>
				({
					name: id,
					mode: 'full',
					id,
					timestampEnd: 0,
				}) satisfies ReportFile,
		);
		const read: string[] = [];

		const found = await pinnableReports(files, 1, async ({ name }) => {
			read.push(name);
			return await Promise.resolve(reportOf(name));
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
		expect(pinnableOf()).toBe('unreadable');
	});
});

describe(PinSourceError, () => {
	test('names the Harness and lists eligible report IDs after a rejection', () => {
		expect.assertions(1);

		const { message } = new PinSourceError('claude', { reason: 'unknown', prefix: 'ff' }, [
			fullReport(NEW),
		]);

		expect(message).toBe(
			[
				'claude: No report ID starts with ff.',
				'The newest complete full reports of the whole suite:',
				'  ab000000  2026-11-29T00:00:00Z  targets IMPROVED',
			].join('\n'),
		);
	});
});

function reportOf(name: string): FullSource | undefined {
	switch (name) {
		case 'b':
			return; // Unreadable report.
		case 'c':
			return { ...fullReport(name), stopped: { reason: 'interrupt' } };
		default:
			return fullReport(name);
	}
}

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
