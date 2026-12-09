import { describe, expect, test, vi } from 'vitest';

import { ChainLocks } from './chains.ts';

describe(ChainLocks, () => {
	test('lets overlapping jobs of a chain share one grant and one read', async () => {
		expect.assertions(3);

		const { events, locks } = lockLog();
		const read = vi.fn<(last: string | undefined) => Promise<string>>(
			async () => await Promise.resolve('first'),
		);
		const [one, two] = await Promise.all([locks.hold('a', read), locks.hold('a', read)]);
		one[Symbol.dispose]();
		events.push('one left');
		two[Symbol.dispose]();

		expect([one.value, two.value]).toStrictEqual(['first', 'first']);
		expect(read).toHaveBeenCalledOnce();
		expect(events).toStrictEqual(['grant a', 'one left', 'release a']);
	});

	test('reads the chain again with the last value after a release', async () => {
		expect.assertions(3);

		const { events, locks } = lockLog();
		{
			using _ = await locks.hold('a', async () => await Promise.resolve('first'));
		}
		const read = vi.fn<(last: string | undefined) => Promise<string>>(
			async () => await Promise.resolve('second'),
		);
		using held = await locks.hold('a', read);

		expect(held.value).toBe('second');
		expect(read).toHaveBeenCalledWith('first');
		expect(events).toStrictEqual(['grant a', 'release a', 'grant a']);
	});

	test('releases the lock of a failed read and grants the next job anew', async () => {
		expect.assertions(2);

		const { events, locks } = lockLog();
		await expect(
			locks.hold('a', async () => await Promise.reject(new Error('deleted'))),
		).rejects.toThrow('deleted');
		using _ = await locks.hold('a', async () => await Promise.resolve('second'));

		expect(events).toStrictEqual(['grant a', 'release a', 'grant a']);
	});
});

/** The grants and releases of the lock of each chain in their order. */
function lockLog() {
	const events: string[] = [];
	const locks = new ChainLocks<string>(async chain => {
		events.push(`grant ${chain}`);
		return await Promise.resolve({
			[Symbol.dispose]() {
				events.push(`release ${chain}`);
			},
		});
	});
	return { events, locks };
}
