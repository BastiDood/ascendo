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

test('a delegated lookup retains its arguments, result, and return order without a main transcript', () => {
	expect.assertions(2);
	const { text, calls } = projectSession(trace, 'events', databases);
	expect(JSON.parse(text)).toMatchObject({
		current: {
			main: 'root',
			threads: [{ ...child, dispatches: [1] }, { id: 'root' }],
			gaps: [{ kind: 'missing-transcript', threadId: 'root' }],
			events: '+events.jsonl',
			calls: '+calls.jsonl',
		},
	});
	expect(calls).toBe([request, failed].map(call => `${JSON.stringify(call)}\n`).join(''));
});

test('the digest covers the events and the calls', () => {
	expect.assertions(2);
	const { digest } = projectSession(trace, 'events', databases);
	const { digest: changed } = projectSession(trace, 'different', databases);
	const { digest: fewer } = projectSession(
		{ ...trace, dispatches: [request] },
		'events',
		databases,
	);
	expect(changed).not.toBe(digest);
	expect(fewer).not.toBe(digest);
});
