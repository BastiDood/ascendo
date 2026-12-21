import { expect, test } from 'vitest';

import { createTrace } from '#run/trace.ts';

import { projectSession } from './session.ts';

const databases = { available: true, value: {} } as const;
const request = {
	server: 'catalog',
	tool: 'lookup',
	toolUseId: 'query',
	attempt: 1,
	dispatch: 1,
	returned: 4,
	input: { query: 'pencil' },
	result: { type: 'structured', value: { quantity: 3 } },
} as const;
const failed = {
	...request,
	attempt: 2,
	dispatch: 2,
	returned: 3,
	toolUseId: 'failed',
	result: { type: 'error', text: 'denied' },
} as const;
const event = {
	kind: 'request',
	format: 'json',
	position: { source: { kind: 'log' }, line: 1, block: 0 },
	threadId: '../child',
	toolUseId: 'query',
	name: 'lookup',
	input: request.input,
} as const;
const child = { id: event.threadId, parentId: 'root', parentToolUseId: 'spawn' };
const trace = createTrace({
	main: 'root',
	messages: [],
	calls: {},
	skills: [],
	dispatches: [failed, request],
	activity: {
		threads: [child],
		events: [event],
		gaps: [{ kind: 'missing-transcript', threadId: 'root' }],
	},
});
const transcript = { history: { id: child.id, inherited: 2 }, path: 'private', digest: 'original' };

test('a delegated lookup retains its arguments, result, and return order without a main transcript', () => {
	expect.assertions(3);
	const { text, calls, copies } = projectSession(trace, [transcript], databases);
	expect(copies).toStrictEqual([{ path: 'private', target: '+native/0.jsonl' }]);
	expect(JSON.parse(text)).toMatchObject({
		current: {
			native: {
				available: true,
				value: {
					main: 'root',
					threads: [
						{
							...child,
							dispatches: [1],
							inherited: 2,
							transcript: { available: true, value: '+native/0.jsonl' },
						},
						{ id: 'root', transcript: { available: false } },
					],
					gaps: [{ kind: 'missing-transcript', threadId: 'root' }],
				},
			},
			calls: { available: true, value: '+calls.jsonl' },
		},
	});
	expect(calls).toBe([request, failed].map(call => `${JSON.stringify(call)}\n`).join(''));
});

test('the SDK can link a dispatch even when the delegated transcript is unavailable', () => {
	expect.assertions(1);
	const { text } = projectSession(trace, [], databases);
	expect(JSON.parse(text)).toMatchObject({
		current: {
			native: {
				value: {
					threads: [
						{ id: child.id, dispatches: [1], transcript: { available: false } },
						{ id: 'root' },
					],
				},
			},
		},
	});
});

test('the digest covers transcript contents and calls independently of Store paths', () => {
	expect.assertions(3);
	const { digest } = projectSession(trace, [transcript], databases);
	const { digest: moved } = projectSession(
		trace,
		[{ ...transcript, path: 'elsewhere' }],
		databases,
	);
	const { digest: changed } = projectSession(
		trace,
		[{ ...transcript, digest: 'different' }],
		databases,
	);
	const { digest: fewer } = projectSession(
		{ ...trace, dispatches: [request] },
		[transcript],
		databases,
	);
	expect(moved).toBe(digest);
	expect(changed).not.toBe(digest);
	expect(fewer).not.toBe(digest);
});
