import type { Totals } from '@ascendo/core/harness';
import { describe, expect, test } from 'vitest';

import { TurnRecord } from './turn.ts';

const USAGE = {
	input_tokens: 1000,
	cached_input_tokens: 600,
	cache_write_input_tokens: 300,
	output_tokens: 50,
	reasoning_output_tokens: 20,
};

describe(TurnRecord, () => {
	test('reports the totals of a completed turn at once with only the uncached input as input', () => {
		expect.assertions(2);

		const { record, reported } = recordOf('gpt-6-luna');
		record.observe({
			type: 'item.completed',
			item: { id: 'a', type: 'agent_message', text: 'Hi.' },
		});
		record.observe({ type: 'turn.completed', usage: USAGE });
		const totals = {
			usage: new Map([
				[
					'gpt-6-luna',
					{
						inputTokens: 100,
						outputTokens: 50,
						cacheReadInputTokens: 600,
						cacheCreationInputTokens: 300,
					},
				],
			]),
		};

		expect(reported).toStrictEqual([totals]);
		expect(record.result('t', 7)).toStrictEqual({
			items: [{ id: 'a', type: 'agent_message', text: 'Hi.' }],
			session: { model: 'gpt-6-luna', outcome: 'completed', durationMs: 7, errors: [] },
			unfinished: false,
			threadId: 't',
			totals,
		});
	});

	test('tells of a command that never ended', () => {
		expect.assertions(2);

		const { record } = recordOf('m');
		const item = {
			id: 'a',
			type: 'command_execution',
			command: 'node serve.js',
			aggregated_output: '',
			status: 'in_progress',
		} as const;
		record.observe({ type: 'item.started', item });
		const { unfinished: running } = record.result('t', 1);
		expect(running).toBe(true);

		record.observe({ type: 'item.completed', item: { ...item, status: 'completed' } });
		const { unfinished: ended } = record.result('t', 1);
		expect(ended).toBe(false);
	});

	test('drops the errors of retries that a completed turn recovered from', () => {
		expect.assertions(1);

		const { record } = recordOf('m');
		record.observe({ type: 'error', message: 'stream error: 429 Too Many Requests; retrying' });
		record.observe({ type: 'turn.completed', usage: USAGE });
		const { session } = record.result(null, 1);
		expect(session.errors).toStrictEqual([]);
	});

	test('fails a turn that never completed and keeps its errors', () => {
		expect.assertions(2);

		const { record: failed } = recordOf('m');
		failed.observe({
			type: 'turn.failed',
			error: { message: "You've hit your usage limit." },
		});
		const { session } = failed.result(null, 1);

		const { record: silent } = recordOf('m');
		const { session: unanswered } = silent.result(null, 1);

		expect(session).toStrictEqual({
			model: 'm',
			outcome: 'failed',
			durationMs: 1,
			errors: ["You've hit your usage limit."],
		});
		expect(unanswered.errors).toStrictEqual(['The session ended without a result.']);
	});
});

/** A record whose reported totals the test can read. */
function recordOf(model: string) {
	const reported: Totals[] = [];
	const record = new TurnRecord(model, totals => {
		reported.push(totals);
	});
	return { record, reported };
}
