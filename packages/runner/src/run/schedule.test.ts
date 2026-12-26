import { expect, test } from 'vitest';

import { Scheduler } from './schedule.ts';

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
