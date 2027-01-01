import { describe, expect, test } from 'vitest';

import { Warmup } from './warmup.ts';

describe(Warmup, () => {
	test('the other Sessions start together as soon as the first one ends', async () => {
		expect.assertions(3);
		const { started, first, others } = startThree('first-then-parallel');
		expect(started).toStrictEqual([1]);
		first.resolve('done');
		await expect(first.promise).resolves.toBe('done');
		await Promise.all(others);
		expect(started).toStrictEqual([1, 2, 3]);
	});

	test('parallel Sessions never wait', () => {
		expect.assertions(1);
		const { started } = startThree('parallel');
		expect(started).toStrictEqual([1, 2, 3]);
	});

	test('a failed first Session starts none of the others', async () => {
		expect.assertions(3);
		const { started, first, sent, others } = startThree('first-then-parallel');
		first.reject(new Error('failed'));
		await expect(sent).rejects.toThrow('failed');
		const settled = await Promise.allSettled(others);
		expect(settled.map(({ status }) => status)).toStrictEqual(['rejected', 'rejected']);
		expect(started).toStrictEqual([1]);
	});
});

/** Only the first Session waits for the test. */
function startThree(runs: 'first-then-parallel' | 'parallel') {
	const warmup = new Warmup(runs);
	const first = Promise.withResolvers<string>();
	const started: number[] = [];
	const sent = warmup.run(async () => {
		started.push(1);
		return await first.promise;
	});
	const others = Array.from(
		{ length: 2 },
		async (_, index) =>
			await warmup.run(async () => {
				started.push(index + 2);
				return await Promise.resolve('done');
			}),
	);
	return { started, first, sent, others };
}
