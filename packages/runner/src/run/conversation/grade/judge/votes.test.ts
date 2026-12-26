import { assert, describe, expect, test } from 'vitest';

import { castVotes } from './votes.ts';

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
