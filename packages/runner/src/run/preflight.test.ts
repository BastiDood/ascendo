import { Memo } from '@ascendo/adapter/memo';
import { assert, expect, test } from 'vitest';

import { checkStart } from './preflight.ts';
import { stopOf } from './stop.ts';
import type { RecordingAssertion } from './turns/index.ts';

const assertion: RecordingAssertion = {
	turn: 'setup/ask',
	condition: 'plugin',
	session: 'recorded',
	checks: [{ id: 'scope.ts', result: 'FAIL' }],
	valid: false,
};

test('an invalid Recording stops the other Harness before its first Wave', async () => {
	expect.assertions(2);
	const failure = new AbortController();
	const other = AbortSignal.any([failure.signal]);
	await checkStart(Promise.resolve({ start: { kind: 'blocked', assertion } }), {
		harness: 'stub',
		signal: failure.signal,
		failure,
	});
	const stop = stopOf(false, other);
	expect(stop?.reason).toBe('error');
	assert(stop?.reason === 'error');
	expect(stop.message).toContain('setup/ask');
});

test('a rejected Recording stops preflight without replacing an earlier stop', async () => {
	expect.assertions(2);
	const failure = new AbortController();
	const options = { harness: 'stub', signal: failure.signal, failure };
	await checkStart(Promise.reject(new Error('capture failed')), options);
	const reason: unknown = failure.signal.reason;
	expect(failure.signal.aborted).toBe(true);
	await checkStart(Promise.resolve({ start: { kind: 'blocked', assertion } }), options);
	expect(failure.signal.reason).toBe(reason);
});

test('a Case resumes the same Recording that preflight checked', async () => {
	expect.assertions(2);
	const failure = new AbortController();
	const calls: string[] = [];
	const recordings = new Memo(async (job: string) => {
		calls.push(job);
		return await Promise.resolve({ start: { kind: 'turn' } } as const);
	});
	await checkStart(recordings.get('ask'), { harness: 'stub', signal: failure.signal, failure });
	await recordings.get('ask');
	expect(calls).toStrictEqual(['ask']);
	expect(failure.signal.aborted).toBe(false);
});
