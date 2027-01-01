import { expect, test } from 'vitest';

import { caseOf, judgeOf } from '#suite/discover/cases/case.fixture.ts';

import { prioritiesOf } from './priority.ts';

test('ranks a message by the longest path to a Case that waits for it', () => {
	expect.assertions(2);

	const plain = caseOf();
	const judged = caseOf({ judges: [judgeOf('answer.md', { votes: 3 })] });
	const messages = [
		{ path: [0], case: plain },
		{ path: [0, 1], case: plain },
		{ path: [0, 1, 2], case: judged },
		{ path: [0, 3], case: plain },
	] as const;
	const all = prioritiesOf(messages, 'first-then-parallel', new Set([0, 1, 2, 3]));
	const short = prioritiesOf(messages, 'first-then-parallel', new Set([3]));
	expect(Array.from({ length: messages.length }, (_, index) => all(index))).toStrictEqual([
		{ send: 5, after: 4 },
		{ send: 4, after: 3 },
		{ send: 3, after: 0 },
		{ send: 1, after: 0 },
	]);
	expect(short(0)).toStrictEqual({ send: 2, after: 1 });
});

test('counts every Blocking Judge on the path to the only requested Case', () => {
	expect.assertions(3);

	const gated = caseOf({ judges: [judgeOf('gate.md', { votes: 3, blockOnFailure: true })] });
	const messages = [
		{ path: [0], case: gated },
		{ path: [0, 1], case: gated },
		{ path: [0, 1, 2], case: caseOf() },
	] as const;
	const wanted = new Set([2]);
	const priority = prioritiesOf(messages, 'first-then-parallel', wanted);
	const parallel = prioritiesOf(messages, 'parallel', wanted);
	// Three messages need two rounds of Votes at each of the first two replies.
	expect(priority(0)).toStrictEqual({ send: 7, after: 4 });
	expect(priority(1)).toStrictEqual({ send: 4, after: 1 });
	expect(parallel(0)).toStrictEqual({ send: 5, after: 3 });
});

test('an independent Judge competes with the whole path through a Blocking Judge', () => {
	expect.assertions(3);

	const root = caseOf({
		judges: [judgeOf('gate.md', { blockOnFailure: true }), judgeOf('answer.md', { votes: 3 })],
	});
	const messages = [
		{ path: [0], case: root },
		{ path: [0, 1], case: caseOf() },
	] as const;
	const both = prioritiesOf(messages, 'first-then-parallel', new Set([0, 1]));
	const parent = prioritiesOf(messages, 'first-then-parallel', new Set([0]));
	const child = prioritiesOf(messages, 'first-then-parallel', new Set([1]));
	expect(both(0)).toStrictEqual({ send: 3, after: 1 });
	expect(parent(0)).toStrictEqual({ send: 3, after: 0 });
	expect(child(0)).toStrictEqual({ send: 3, after: 1 });
});
