import { describe, expect, test } from 'vitest';

import type { ReportFile } from '#reports/file.ts';

import { latestReport, pickSource, PinSourceError, type FullSource } from './source.ts';

const SETTINGS = { harness: 'claude', runtime: 'claude', settings: { model: 'opus' } };
const SUFFIX = '0'.repeat(30);
const RETAINED = `aa${SUFFIX}`;
const LOCAL = `ab${SUFFIX}`;
const STARTED = '2026-11-29T00:00:00Z';
const EARLIER = '2026-11-28T00:00:00Z';
const LATER = '2026-11-29T00:00:00.000002Z';

const pin = { report: RETAINED, startedAt: STARTED, name: `2026-11-29T000000Z-${RETAINED}.json` };

describe(pickSource, () => {
	test('prioritizes a retained Pin over the local report with the same ID', () => {
		expect.assertions(1);

		expect(pickSource([pin], [local(RETAINED, STARTED)], 'AA')).toBe(pin);
	});

	test('rejects a prefix shared across retained Pins and local reports', () => {
		expect.assertions(1);

		expect(pickSource([pin], [local(LOCAL, STARTED, 'lite')], 'a')).toStrictEqual({
			reason: 'ambiguous',
			prefix: 'a',
			matches: [RETAINED, LOCAL],
		});
	});

	test('resolves an explicit local ID or a retained Pin after cleanup', () => {
		expect.assertions(3);

		const report = local(LOCAL, STARTED);
		expect(pickSource([pin], [report], 'AB')).toBe(report);
		expect(pickSource([pin], [], 'a')).toBe(pin);
		expect(pickSource([pin], [report], 'ff')).toStrictEqual({
			reason: 'unknown',
			prefix: 'ff',
		});
	});
});

describe(latestReport, () => {
	test('skips newer ineligible reports and stops reading after the selected start time', async () => {
		expect.assertions(2);

		const files = [
			local('lite', LATER, 'lite'),
			local('stopped', LATER),
			local('invalid', LATER),
			local('subset', LATER),
			local('errored', LATER),
			local('eligible', STARTED),
			local('older', EARLIER),
		];
		const read: string[] = [];
		const found = await latestReport(files, async ({ id }) => {
			read.push(id);
			return await Promise.resolve(reportNamed(id));
		});

		expect(found).toStrictEqual(fullReport('eligible'));
		expect(read).toStrictEqual(['stopped', 'invalid', 'subset', 'errored', 'eligible']);
	});

	test('refuses to choose between eligible reports with the same start time', async () => {
		expect.assertions(1);

		const files = [local(LOCAL, LATER), local(RETAINED, LATER), local('older', STARTED)];
		const picked = await latestReport(
			files,
			async ({ id, startedAt }) => await Promise.resolve(fullReport(id, startedAt)),
		);

		expect(picked).toStrictEqual({
			reason: 'tied',
			startedAt: LATER,
			matches: [RETAINED, LOCAL],
		});
	});
});

describe(PinSourceError, () => {
	test('names the Harness and lists eligible report IDs after a rejection', () => {
		expect.assertions(1);

		const { message } = new PinSourceError('claude', { reason: 'unknown', prefix: 'ff' }, [
			fullReport(LOCAL),
		]);

		expect(message).toBe(
			[
				'`claude`: No retained Pin or local report ID starts with `ff`.',
				'The newest full reports that can be pinned:',
				'  `ab000000`  2026-11-29T00:00:00Z  targets IMPROVED',
			].join('\n'),
		);
	});
});

function local(id: string, startedAt: string, mode: ReportFile['mode'] = 'full') {
	const name = `${startedAt.replaceAll(':', '')}-${mode}-${id}.json`;
	return { id, startedAt, mode, name, file: name };
}

function reportNamed(id: string) {
	switch (id) {
		case 'stopped':
		case 'subset':
		case 'errored':
			return id;
		case 'invalid':
			return 'unreadable';
		default:
			return fullReport(id);
	}
}

function fullReport(id: string, startedAt = STARTED) {
	return {
		id,
		startedAt,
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
