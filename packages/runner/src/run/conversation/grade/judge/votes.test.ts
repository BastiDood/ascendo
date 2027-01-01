import { assert, describe, expect, test } from 'vitest';
import { z } from 'zod';

import { castVotes, InvalidVoteError, readVote } from './votes.ts';

const VOTE = { judge: 'refund', vote: 1, retry: 0 };
const INVALID = { ...VOTE, reason: 'missing_output' } as const;

describe(readVote, () => {
	test('an Unavailable result is valid output', () => {
		expect.assertions(1);
		const value = {
			value: null,
			rationale: 'The trace has a gap when the refund could have run.',
		};
		expect(
			readVote(VOTE, { session: { errors: [] }, result: { type: 'output', value } }),
		).toStrictEqual(value);
	});

	test('a failed Session preserves the Vote identity and Harness diagnostics', () => {
		expect.assertions(1);
		const session = { outcome: 'error_max_turns', errors: ['Turn limit reached.'] };
		const result = { type: 'failure', reason: 'session_error' } as const;
		expect(() => readVote(VOTE, { result, session })).toThrow(
			expect.objectContaining({
				name: 'JudgeError',
				...VOTE,
				reason: result.reason,
				session,
			}),
		);
	});

	test('invalid output preserves the reason and retry number', () => {
		expect.assertions(1);
		const result = { type: 'invalid_output', reason: 'structured_output_retries' } as const;
		const session = {
			outcome: 'error_max_structured_output_retries',
			errors: ['Invalid output.'],
		};
		const error = readVote({ ...VOTE, retry: 2 }, { result, session });
		assert(error instanceof InvalidVoteError);
		expect(error).toMatchObject({
			session,
			voteError: { ...VOTE, retry: 2, reason: result.reason },
		});
	});

	test('an omitted `value` is invalid and retains its validation cause', () => {
		expect.assertions(2);
		const result = { type: 'output', value: { rationale: 'The trace has a gap.' } } as const;
		const error = readVote(VOTE, { result, session: { errors: [] } });
		assert(error instanceof InvalidVoteError);
		expect(error.voteError).toStrictEqual({ ...VOTE, reason: 'invalid_verdict' });
		expect(error.cause).toBeInstanceOf(z.ZodError);
	});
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
		const result = castVotes(3, order, 1, async ({ vote, remaining }) => {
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

	test('retries only an invalid Vote and keeps its position', async () => {
		expect.assertions(2);
		const calls: number[] = [];
		const unavailable = { value: null, rationale: 'The trace has a gap.' };
		const pass = { value: true, rationale: 'The agent issued the refund.' };
		const fail = { value: false, rationale: 'The query shows no refund.' };
		const answers = [unavailable, new InvalidVoteError(INVALID, { errors: [] }), fail, pass];
		const result = await castVotes(3, 'parallel', 1, async ({ vote }) => {
			calls.push(vote);
			return await Promise.resolve(answers.shift());
		});
		expect(result).toStrictEqual([unavailable, pass, fail]);
		expect(calls).toStrictEqual([1, 2, 3, 2]);
	});

	test('an exhausted first Vote leaves dependent Votes uncast', async () => {
		expect.assertions(2);
		const calls: number[] = [];
		const result = await castVotes(3, 'first-then-parallel', 1, async ({ vote }) => {
			calls.push(vote);
			return await Promise.resolve(new InvalidVoteError(INVALID, { errors: [] }));
		});
		expect(result).toBeInstanceOf(InvalidVoteError);
		expect(calls).toStrictEqual([1, 1]);
	});

	test.for([
		{ limit: 0, expected: [0] },
		{ limit: 3, expected: [0, 1, 2, 3] },
	])('limits each Vote to `$limit` retries', async ({ limit, expected }) => {
		expect.assertions(2);
		const calls: number[][] = [[], []];
		const result = await castVotes(2, 'parallel', limit, async ({ vote, retry }) => {
			calls[vote - 1]?.push(retry);
			return await Promise.resolve(new InvalidVoteError(INVALID, { errors: [] }));
		});
		expect(result).toBeInstanceOf(InvalidVoteError);
		expect(calls).toStrictEqual([expected, expected]);
	});

	test('a parallel Session error still propagates after an invalid Vote', async () => {
		expect.assertions(1);
		const failure = new Error('Session failed.');
		const invalid = new InvalidVoteError(INVALID, { errors: [] });
		const answers = [
			Promise.resolve(invalid),
			Promise.reject(failure),
			Promise.resolve(invalid),
		];
		await expect(castVotes(2, 'parallel', 1, async () => await answers.shift())).rejects.toBe(
			failure,
		);
	});

	test('stops after a failed first Vote when the others depend on it', async () => {
		expect.assertions(2);
		const started: number[] = [];
		const failure = new Error('Session failed.');
		await expect(
			castVotes(3, 'first-then-parallel', 1, ({ vote }) => {
				started.push(vote);
				throw failure;
			}),
		).rejects.toBe(failure);
		expect(started).toStrictEqual([1]);
	});
});
