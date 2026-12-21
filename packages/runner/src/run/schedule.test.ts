import { expect, test } from 'vitest';

import { Scheduler } from './schedule.ts';

test('a stopped Harness holds its running slot until settlement and skips queued work', async () => {
	expect.assertions(3);
	const scheduler = new Scheduler(1);
	const stop = new AbortController();
	const first = scheduler.slotsFor(stop.signal, 'sequential');
	const { signal } = new AbortController();
	const other = scheduler.slotsFor(signal, 'parallel');
	const gate: PromiseWithResolvers<void> = Promise.withResolvers();
	const started: string[] = [];
	const running = first.run(1, async () => {
		started.push('running');
		await gate.promise;
	});
	const waiting = first.run(4, async () => {
		started.push('cancelled');
		await gate.promise;
	});
	const low = other.run(1, async () => {
		started.push('low');
		await gate.promise;
	});
	const high = other.run(3, async () => {
		started.push('high');
		await gate.promise;
	});
	stop.abort(new Error('stopped'));
	expect(started).toStrictEqual(['running']);
	gate.resolve();
	await expect(waiting).rejects.toThrow('stopped');
	await Promise.all([running, low, high]);
	expect(started).toStrictEqual(['running', 'high', 'low']);
});

test('sequential Attempts wait outside the queue and release their key on failure', async () => {
	expect.assertions(3);
	const scheduler = new Scheduler(2);
	const { signal } = new AbortController();
	const slots = scheduler.slotsFor(signal, 'sequential');
	const gate: PromiseWithResolvers<void> = Promise.withResolvers();
	const events: string[] = [];
	const first = slots.runAttempt('a', 1, async () => {
		events.push('first');
		await gate.promise;
		throw new Error('failed');
	});
	const second = slots.runAttempt('a', 1, async () => {
		events.push('second');
		await gate.promise;
	});
	await slots.runAttempt('b', 1, async () => {
		events.push('other');
		await Promise.resolve();
	});
	expect(events).toStrictEqual(['first', 'other']);
	gate.resolve();
	await expect(first).rejects.toThrow('failed');
	await second;
	expect(events).toStrictEqual(['first', 'other', 'second']);
});

test('parallel Attempts can fill both slots with the same key', async () => {
	expect.assertions(1);
	const scheduler = new Scheduler(2);
	const { signal } = new AbortController();
	const slots = scheduler.slotsFor(signal, 'parallel');
	const gate: PromiseWithResolvers<void> = Promise.withResolvers();
	let started = 0;
	const first = slots.runAttempt('a', 1, run);
	const second = slots.runAttempt('a', 1, run);
	async function run() {
		++started;
		await gate.promise;
	}
	expect(started).toBe(2);
	gate.resolve();
	await Promise.all([first, second]);
});
