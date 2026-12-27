import { expect, test } from 'vitest';

import { SlotQueue } from './slots.ts';

test('a stop rejects queued Sessions immediately but keeps the running slot until settlement', async () => {
	expect.assertions(3);
	const queue = new SlotQueue(1);
	const stop = new AbortController();
	const { signal } = new AbortController();
	const gate: PromiseWithResolvers<void> = Promise.withResolvers();
	const started: string[] = [];
	const running = queue.run(1, stop.signal, async () => {
		started.push('running');
		await gate.promise;
	});
	const waiting = queue.run(4, stop.signal, async () => {
		started.push('cancelled');
		await gate.promise;
	});
	const low = queue.run(1, signal, async () => {
		started.push('low');
		await gate.promise;
	});
	const high = queue.run(3, signal, async () => {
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
