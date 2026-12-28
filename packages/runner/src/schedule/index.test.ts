import { setImmediate } from 'node:timers/promises';

import type { Condition } from '@ascendo/reporter';
import { describe, expect, test } from 'vitest';

import type { ReadRun } from '#score/index.ts';

import { schedule, type ScheduledCase, type ScheduledConversation } from './index.ts';

describe(schedule, () => {
	test('gives a passing Canary one more Attempt at a time up to the limit', async () => {
		expect.assertions(2);
		const suite = suiteOf(canary('refund'));
		const runs = await schedule({ ...suite, limit: 4 });
		expect(runs).toHaveLength(4);
		expect(suite.started).toStrictEqual(Array.from({ length: 4 }, () => 'refund plugin'));
	});

	test('a Role goes on while a conversation of the other one still runs', async () => {
		expect.assertions(1);
		const slow = Promise.withResolvers<unknown>();
		const suite = suiteOf(canary('slow', { until: slow.promise }), target('quick'));
		const finished = schedule({ ...suite, limit: 3 });
		await settled();
		expect(suite.started.filter(name => name === 'quick plugin')).toHaveLength(3);
		slow.resolve(null);
		await finished;
	});

	test('a Canary that loses credit starts the Baselines before the others end', async () => {
		expect.assertions(1);
		const slow = Promise.withResolvers<unknown>();
		const suite = suiteOf(
			canary('broken', { score: 0 }),
			canary('slow', { until: slow.promise }),
		);
		const finished = schedule({ ...suite, limit: 1 });
		await settled();
		expect(suite.started).toStrictEqual([
			'broken plugin',
			'slow plugin',
			'broken baseline',
			'slow baseline',
		]);
		slow.resolve(null);
		await finished;
	});

	test('an interrupted Run holds back its own Role only', async () => {
		expect.assertions(1);
		const suite = suiteOf(canary('cut', { score: null }), target('refund'));
		await schedule({ ...suite, limit: 2 });
		expect(suite.started.filter(name => name.endsWith('plugin'))).toStrictEqual([
			'cut plugin',
			'refund plugin',
			'refund plugin',
		]);
	});

	test('asks for nothing after it aborts', async () => {
		expect.assertions(1);
		const suite = suiteOf(canary('refund'));
		const runs = await schedule({ ...suite, limit: 4, signal: AbortSignal.abort() });
		expect(runs).toStrictEqual([]);
	});
});

/** Each Case is a conversation of its own. `started` lists every step that one takes. */
function suiteOf(...cases: readonly Subject[]) {
	const started: string[] = [];
	return { cases, started, conversations: [...conversationsOf()] };

	function* conversationsOf() {
		for (const subject of cases) {
			yield conversationOf(subject, 'baseline');
			yield conversationOf(subject, 'plugin');
		}
	}

	function conversationOf(
		{ id, score, until }: Subject,
		condition: Condition,
	): ScheduledConversation<ReadRun> {
		return {
			condition,
			cases: [id],
			async run(demand) {
				started.push(`${id} ${condition}`);
				if (condition === 'plugin') await until;
				return Array.from({ length: demand.get(id) ?? 0 }, (_, index): ReadRun => {
					const run = { case: id, condition, attempt: index + 1 };
					return score === null
						? { ...run, status: 'interrupted' }
						: { ...run, status: 'completed', score };
				});
			},
		};
	}
}

function target(id: string): Subject {
	return { ...canary(id, { score: 0.5 }), role: 'target' };
}

function canary(id: string, own: Partial<Subject> = {}): Subject {
	return { id, root: id, role: 'canary', needsBaseline: false, score: 1, ...own };
}

/** Everything that waits for no conversation has run. */
async function settled() {
	for (let turn = 0; turn < 20; ++turn) {
		// oxlint-disable-next-line no-await-in-loop -- each turn can start the next one
		await setImmediate();
	}
}

interface Subject extends ScheduledCase {
	/** Null for a Run without a result. */
	readonly score: number | null;
	readonly until?: Promise<unknown>;
}
