import { expect, test } from 'vitest';

import { SlotQueue, Slots } from './slots.ts';

test('a newly ready Blocking Vote outranks a Vote arriving as the agent finishes', async () => {
	expect.assertions(1);
	const { signal } = new AbortController();
	const slots = new Slots(new SlotQueue(1), signal);
	const started: string[] = [];
	const finishing: PromiseWithResolvers<void> = Promise.withResolvers();
	const agent = slots.run(3, async () => {
		started.push('agent');
		await Promise.resolve();
		finishing.resolve();
	});

	await finishing.promise;
	// The task has returned. The queue still owns its slot.
	await Promise.resolve();

	const other = slots.vote(1, async () => {
		started.push('other');
		await Promise.resolve();
	});
	await agent;
	await slots.vote(2, async () => {
		started.push('blocking');
		await Promise.resolve();
	});
	await other;
	expect(started).toStrictEqual(['agent', 'blocking', 'other']);
});

test('a queued Vote precedes an agent Session only at equal or greater depth', async () => {
	expect.assertions(1);
	const { signal } = new AbortController();
	const slots = new Slots(new SlotQueue(1), signal);
	const started: string[] = [];
	const queued = [
		slots.run(2, start.bind(null, 'agent')),
		slots.vote(2, start.bind(null, 'first Vote')),
		slots.vote(2, start.bind(null, 'second Vote')),
		slots.run(3, start.bind(null, 'longer path')),
	];
	await Promise.all(queued);
	expect(started).toStrictEqual(['longer path', 'first Vote', 'second Vote', 'agent']);

	async function start(name: string) {
		started.push(name);
		await Promise.resolve();
	}
});

test('a stop rejects queued Sessions immediately but keeps the running slot until settlement', async () => {
	expect.assertions(3);
	const queue = new SlotQueue(1);
	const stop = new AbortController();
	const { signal } = new AbortController();
	const gate: PromiseWithResolvers<void> = Promise.withResolvers();
	const active: PromiseWithResolvers<void> = Promise.withResolvers();
	const started: string[] = [];
	const running = queue.run(1, stop.signal, async () => {
		started.push('running');
		active.resolve();
		await gate.promise;
	});
	await active.promise;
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

test('a task that ends the opening keeps the next one from taking its slot', async () => {
	expect.assertions(2);
	const { signal } = new AbortController();
	const slots = new Slots(new SlotQueue(1), signal);
	const opening = new AbortController();
	const reason = new Error('A Session errored.');
	const started: string[] = [];
	const first = slots.run(1, async () => {
		started.push('first');
		await Promise.resolve();
		opening.abort(reason);
	});
	const next = slots.run(
		1,
		async () => {
			started.push('next');
			await Promise.resolve();
		},
		opening.signal,
	);
	await expect(next).rejects.toBe(reason);
	await first;
	expect(started).toStrictEqual(['first']);
});
