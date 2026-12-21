import { expect, test, vi } from 'vitest';

import { once } from './settle.ts';

test('the first caller starts work shared by concurrent and later callers', async () => {
	expect.assertions(4);
	const start = vi.fn<() => Promise<string[]>>().mockResolvedValue([]);
	const read = once(start);
	expect(start).not.toHaveBeenCalled();
	const [first, second] = await Promise.all([read(), read()]);
	expect(second).toBe(first);
	await expect(read()).resolves.toBe(first);
	expect(start).toHaveBeenCalledOnce();
});

test('a failed acquisition stays failed for the rest of the scope', async () => {
	expect.assertions(3);
	const error = new Error('unavailable');
	const start = vi.fn<() => Promise<never>>().mockRejectedValue(error);
	const read = once(start);
	await expect(read()).rejects.toBe(error);
	await expect(read()).rejects.toBe(error);
	expect(start).toHaveBeenCalledOnce();
});
