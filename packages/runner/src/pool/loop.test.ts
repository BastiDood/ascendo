import { describe, expect, test } from 'vitest';

import { forEachConcurrently } from './loop.ts';

describe(forEachConcurrently, () => {
	test('calls the work on each item once with at most the given number of calls at once', async () => {
		expect.assertions(2);

		const gate: PromiseWithResolvers<void> = Promise.withResolvers();
		const taken: number[] = [];
		let running = 0;
		let most = 0;

		const pool = forEachConcurrently([1, 2, 3, 4, 5], 2, async item => {
			++running;
			most = Math.max(most, running);
			taken.push(item);
			await gate.promise;
			--running;
		});
		gate.resolve();
		await pool;

		expect(most).toBe(2);
		expect(taken).toStrictEqual([1, 2, 3, 4, 5]);
	});
});
