import { commandOutcome } from '@ascendo/reporter';
import { expect, test } from 'vitest';

import { HTML_REPORT } from './report/index.ts';
import { summarize } from './run.ts';

test('keeps enforcement findings for another Harness when one Harness stops', () => {
	expect.assertions(1);
	const id = '0123456789abcdef9876543210fedcba';

	const result = summarize(
		commandOutcome([
			{
				harness: 'first',
				file: 'first.json',
				report: {
					id,
					runs: [],
					cases: [
						{
							id: 'refund',
							plugin: { summary: { runs: 0 } },
							enforcement: {
								cleared: [],
								blocked: [],
								passed: [],
								failed: [],
								unresolved: [],
								comparisons: [],
							},
						},
					],
				},
			},
			{
				harness: 'second',
				file: 'second.json',
				report: { id, runs: [], cases: [], stopped: { reason: 'rate_limit' } },
			},
		]),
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
				unresolved: 1,
			},
			{
				harness: 'second',
				file: 'second.json',
				json: `ascendo://reports/second/${id}.json`,
				html: `ascendo://reports/second/${id}.html`,
				unresolved: 0,
				stopped: 'rate_limit',
			},
		],
	});
});
