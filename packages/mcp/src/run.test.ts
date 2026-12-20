import { expect, test } from 'vitest';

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

	const result = summarize({
		reports: [
			{ harness: 'first', file: 'first.json', report: { id: 'ab' } },
			{ harness: 'second', file: 'second.json', report: { id: 'ab' } },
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
	});

	expect(result).toMatchObject({
		outcome: 'stopped',
		reports: [
			{ harness: 'first', file: 'first.json', failed: 2, regressions: ['target'] },
			{ harness: 'second', file: 'second.json', failed: 0, stopped: 'rate_limit' },
		],
	});
});
