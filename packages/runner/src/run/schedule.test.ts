import { assert, describe, expect, test } from 'vitest';

import { Scheduler, castVotes, scheduleAttempts } from './schedule.ts';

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

test('cached grades and the next sequential Session can proceed before earlier grades finish', async () => {
	expect.assertions(5);
	const lengths: number[] = [];
	const gate: PromiseWithResolvers<void> = Promise.withResolvers();
	const grading: PromiseWithResolvers<void> = Promise.withResolvers();
	const next: PromiseWithResolvers<void> = Promise.withResolvers();
	const starts = new Map([[5, next]]);
	const events: string[] = [];
	const result = scheduleAttempts<number, number>({ first: 3, last: 5 }, 'sequential', {
		cached: new Map([
			[1, 1],
			[4, 4],
			[6, 6],
		]),
		onFinished(value) {
			events.push(`done ${value}`);
		},
		async run(attempt, remaining) {
			lengths.push(remaining);
			events.push(`run ${attempt}`);
			starts.get(attempt)?.resolve();
			await gate.promise;
			return attempt;
		},
		async grade(attempt, session) {
			events.push(`grade ${attempt}`);
			await grading.promise;
			return session;
		},
		interrupt(_, error) {
			throw error;
		},
	});
	expect(events).toStrictEqual(['run 3', 'grade 4']);
	gate.resolve();
	await next.promise;
	expect(lengths).toStrictEqual([2, 1]);
	expect(events).toContain('grade 3');
	expect(events).not.toContain('done 4');
	grading.resolve();
	await expect(result).resolves.toStrictEqual([3, 4, 5]);
});

test('a failed parallel Session cannot release the Chain before its sibling finishes', async () => {
	expect.assertions(4);
	const lengths: number[] = [];
	const sessions = Array.from({ length: 2 }, () => Promise.withResolvers<number>());
	const [first, second, ...rest] = sessions;
	assert(typeof first !== 'undefined');
	assert(typeof second !== 'undefined');
	assert(rest.length === 0);
	const interrupted: PromiseWithResolvers<void> = Promise.withResolvers();
	const events: number[] = [];
	const finished: number[] = [];
	const result = scheduleAttempts({ first: 1, last: 2 }, 'parallel', {
		cached: new Map<number, number>(),
		onFinished(value) {
			finished.push(value);
		},
		async run(attempt, remaining) {
			lengths.push(remaining);
			events.push(attempt);
			const session = sessions[attempt - 1];
			assert(typeof session !== 'undefined');
			return await session.promise;
		},
		async grade() {
			return await second.promise;
		},
		interrupt() {
			interrupted.resolve();
			return 0;
		},
	});
	expect(lengths).toStrictEqual([1, 1]);
	expect(events).toStrictEqual([1, 2]);
	first.reject(new Error('failed'));
	await interrupted.promise;
	expect(finished).toStrictEqual([0]);
	second.resolve(2);
	await expect(result).resolves.toStrictEqual([0, 2]);
});

test('a failed prerequisite interrupts dependent Runs without starting them', async () => {
	expect.assertions(2);
	const started: number[] = [];
	const result = await scheduleAttempts<number, number>({ first: 1, last: 3 }, 'sequential', {
		cached: new Map<number, number>(),
		run(attempt) {
			started.push(attempt);
			throw new Error('failed');
		},
		async grade(_, session) {
			return await Promise.resolve(session);
		},
		interrupt(attempt) {
			return -attempt;
		},
		onFinished(value) {
			started.push(value);
		},
	});
	expect(started).toStrictEqual([1, -1, -2, -3]);
	expect(result).toStrictEqual([-1, -2, -3]);
});
