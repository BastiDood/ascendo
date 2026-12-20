import { expect, test } from 'vitest';

import { HTML_REPORT } from './report/index.ts';
import { MissingHarnessOutcomeError, summarize } from './run.ts';

test('rejects a report without a matching Harness outcome', () => {
	expect.assertions(1);

	expect(() => {
		summarize({
			reports: [{ harness: 'first', file: 'first.json', report: { id: 'ab' } }],
			outcome: { reason: 'success', details: [] },
		});
	}).toThrow(
		expect.objectContaining({
			name: MissingHarnessOutcomeError.name,
			harness: 'first',
			report: 'ab',
		}),
	);
});

test('keeps enforcement findings for another Harness when one Harness stops', () => {
	expect.assertions(1);
	const id = '0123456789abcdef9876543210fedcba';

	const result = summarize(
		{
			reports: [
				{ harness: 'first', file: 'first.json', report: { id } },
				{ harness: 'second', file: 'second.json', report: { id } },
			],
			outcome: {
				reason: 'stopped',
				details: [
					{
						harness: 'second',
						stopped: { reason: 'rate_limit' },
						failed: 0,
						unresolved: 0,
						regressions: [],
					},
					{ harness: 'first', failed: 2, unresolved: 0, regressions: ['target'] },
				],
			},
		},
		HTML_REPORT.uri,
	);

	expect(result).toMatchObject({
		outcome: 'stopped',
		reports: [
			{
				harness: 'first',
				file: 'first.json',
				json: `ascendo://reports/first/${id}.json`,
				html: `ascendo://reports/first/${id}.html`,
				failed: 2,
				regressions: ['target'],
			},
			{
				harness: 'second',
				file: 'second.json',
				json: `ascendo://reports/second/${id}.json`,
				html: `ascendo://reports/second/${id}.html`,
				failed: 0,
				stopped: 'rate_limit',
			},
		],
	});
});
