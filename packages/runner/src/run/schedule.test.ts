import { assert, describe, expect, test } from 'vitest';

import { Scheduler, castVotes } from './schedule.ts';

test('a stop rejects queued Sessions immediately but keeps the running slot until settlement', async () => {
	expect.assertions(3);
	const scheduler = new Scheduler(1);
	const stop = new AbortController();
	const { signal } = new AbortController();
	const gate: PromiseWithResolvers<void> = Promise.withResolvers();
	const started: string[] = [];
	const running = scheduler.run(1, stop.signal, async () => {
		started.push('running');
		await gate.promise;
	});
	const waiting = scheduler.run(4, stop.signal, async () => {
		started.push('cancelled');
		await gate.promise;
	});
	const low = scheduler.run(1, signal, async () => {
		started.push('low');
		await gate.promise;
	});
	const high = scheduler.run(3, signal, async () => {
		started.push('high');
		await gate.promise;
	});
	const reason = new Error('stopped');
	stop.abort(reason);
	await expect(waiting).rejects.toBe(reason);
	expect(started).toStrictEqual(['running']);
	gate.resolve();
	await Promise.all([running, low, high]);
	expect(started).toStrictEqual(['running', 'high', 'low']);
});

describe(castVotes, () => {
	test.for([
		{ order: 'first-then-parallel', initial: [1], steps: [2, 1, 1] },
		{ order: 'parallel', initial: [1, 2, 3], steps: [1, 1, 1] },
	] as const)('preserves Vote order under $order', async ({ order, initial, steps }) => {
		expect.assertions(3);
		const lengths: number[] = [];
		const gates = Array.from({ length: 3 }, () => Promise.withResolvers<number>());
		const started: number[] = [];
		const result = castVotes(3, order, async (vote, remaining) => {
			lengths.push(remaining);
			started.push(vote);
			const gate = gates[vote - 1];
			assert(typeof gate !== 'undefined');
			return await gate.promise;
		});
		expect(started).toStrictEqual(initial);
		for (const [index, gate] of gates.entries().toArray().reverse()) {
			gate.resolve(index + 1);
		}
		await expect(result).resolves.toStrictEqual([1, 2, 3]);
		expect(lengths).toStrictEqual(steps);
	});

	test('stops after a failed first Vote when the others depend on it', async () => {
		expect.assertions(2);
		const started: number[] = [];
		await expect(
			castVotes(3, 'first-then-parallel', vote => {
				started.push(vote);
				throw new Error('failed');
			}),
		).rejects.toThrow('failed');
		expect(started).toStrictEqual([1]);
	});
});
