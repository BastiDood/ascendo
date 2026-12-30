import type { CallRecord, CallResult, Database, EvidenceGap, GradeContext } from '@ascendo/core';
import type { SessionRecord, Thread } from '@ascendo/core/harness';
import {
	agent,
	callsTo,
	inDispatchOrder,
	inOrder,
	inReturnOrder,
	read,
	reply,
	skill,
	tool,
} from '@ascendo/core/presets';
import { textContent } from '@ascendo/core/presets/marked';
import { describe, expect, expectTypeOf, test } from 'vitest';
import { z } from 'zod';

import { TranscriptBuilder } from '#run/conversation/send/capture/transcript/index.ts';

import { createTrace } from './trace/index.ts';
import { PlannedView } from './workspace.ts';
import { WorkspacePlan } from './workspaces/index.ts';

const NO_FILES = new PlannedView(async () => await Promise.resolve(WorkspacePlan.EMPTY));

const MAIN = { id: 'main' };
const FIRST = { id: 'first', agent: 'extract', parentId: 'main', parentToolUseId: 'spawn-first' };
const SECOND = {
	id: 'second',
	agent: 'extract',
	parentId: 'main',
	parentToolUseId: 'spawn-second',
};
const THREADS = [MAIN, FIRST, SECOND];
const READ_TOOL = tool('Read');
const WRITE_TOOL = tool('Write');
const { requested: READ } = READ_TOOL.withInput({ path: 'provider.md' });
const QUERY = tool({ server: 'data', name: 'query' });
const WITHIN = { agent: 'extract' };

test('markdown checks distinguish missing replies from replies with no text', async () => {
	expect.assertions(6);
	const text = reply.transform(textContent);
	const empty = text.equals('');
	const missing = context([]);
	const present = context([said('main', '---', 1)]);
	expect(empty.sources).toStrictEqual([{ kind: 'trace' }]);
	expect(text.exists.evaluate(missing)).toMatchObject({ value: false });
	expect(text.exists.evaluate(present)).toMatchObject({ value: true });
	await expect(empty.evaluate(missing)).resolves.toMatchObject({ value: null });
	await expect(empty.evaluate(present)).resolves.toMatchObject({ value: true });
	await expect(
		text.equals('Hello World').evaluate(context([said('main', '**Hello** World', 1)])),
	).resolves.toMatchObject({ value: true });
});

test('a Standard Schema must match one request in full', async () => {
	expect.assertions(2);
	const { requested } = tool('lookup').withInput(
		z.object({ account: z.literal('A'), region: z.literal('EU') }),
	);
	const lookup = { ...asked('main', 'first', 1), name: 'lookup' };
	const split = [
		{ ...lookup, input: { account: 'A', region: 'US' } },
		{ ...lookup, toolUseId: 'second', input: { account: 'B', region: 'EU' } },
	];
	await expect(requested.evaluate(context(split))).resolves.toMatchObject({ value: false });
	const complete = { ...lookup, toolUseId: 'third', input: { account: 'A', region: 'EU' } };
	await expect(requested.times(1).evaluate(context([...split, complete]))).resolves.toMatchObject(
		{
			value: true,
		},
	);
});

describe('causal order', () => {
	const order = inOrder(READ, QUERY.requested);

	test('needs the result of a step before the request of the next one', async () => {
		expect.assertions(2);

		const { value } = await order.evaluate(
			context([...readRecords('main', 1, 2), ...query('main', 3, 4)]),
		);
		expect(value).toBe(true);

		// Both requests came before either result.
		const [readStart, readEnd] = readRecords('main', 1, 3);
		const [queryStart, queryEnd] = query('main', 2, 4);
		const parallel = await order.evaluate(context([readStart, queryStart, readEnd, queryEnd]));
		expect(parallel).toMatchObject({
			value: false,
		});
	});

	test('proves nothing for two parallel subagents, whatever their times say', async () => {
		expect.assertions(1);

		const ctx = context([
			spawn('first', 0),
			spawn('second', 0),
			...readRecords('first', 1, 2),
			...query('second', 5, 6),
		]);
		await expect(order.evaluate(ctx)).resolves.toMatchObject({
			value: false,
		});
	});

	test('follows the start of a subagent', async () => {
		expect.assertions(2);

		const { value } = await order.evaluate(
			context([...readRecords('main', 1, 2), spawn('first', 3), ...query('first', 4, 5)]),
		);
		expect(value).toBe(true);

		// The parent read the file only after it had started the subagent.
		const { value: later } = await order.evaluate(
			context([spawn('first', 1), ...readRecords('main', 2, 3), ...query('first', 4, 5)]),
		);
		expect(later).toBe(false);
	});

	test('follows the report of a subagent, also to another subagent', async () => {
		expect.assertions(3);

		const reported = [
			spawn('first', 0),
			...readRecords('first', 1, 2),
			said('first', 'Done.', 3),
			{ ...said('main', 'Done.', 4), role: 'user', sender: 'first' },
		] as const;
		const { value } = await order.evaluate(context([...reported, ...query('main', 5, 6)]));
		expect(value).toBe(true);

		const { value: next } = await order.evaluate(
			context([...reported, spawn('second', 5), ...query('second', 6, 7)]),
		);
		expect(next).toBe(true);

		// The query was already under way when the report came.
		const { value: early } = await order.evaluate(
			context([
				spawn('first', 0),
				...readRecords('first', 1, 2),
				said('first', 'Done.', 3),
				...query('main', 3, 5),
				{ ...said('main', 'Done.', 4), role: 'user', sender: 'first' },
			]),
		);
		expect(early).toBe(false);
	});

	test('follows the result of the call that waited for its subagent', async () => {
		expect.assertions(2);

		const waited = [
			spawn('first', 0),
			...readRecords('first', 1, 2),
			said('first', 'Done.', 3),
		];
		const { value } = await order.evaluate(
			context([...waited, done('main', 'spawn-first', 4), ...query('main', 5, 6)]),
		);
		expect(value).toBe(true);

		// A background call returns at once. It brings no report.
		const { value: background } = await order.evaluate(
			context([
				spawn('first', 0),
				done('main', 'spawn-first', 1),
				...readRecords('first', 2, 3),
				said('first', 'Done.', 4),
				...query('main', 5, 6),
			]),
		);
		expect(background).toBe(false);
	});

	test('joins a subagent that ended without an answer', async () => {
		expect.assertions(2);

		const failed = [
			spawn('first', 0),
			...readRecords('first', 1, 2),
			ended('first', 3),
			{
				...said('main', 'It failed.', 4),
				role: 'user',
				sender: 'first',
				ends: 'spawn-first',
			},
		] as const;
		const { value } = await order.evaluate(context([...failed, ...query('main', 5, 6)]));
		expect(value).toBe(true);

		// The next subagent starts after the end of the first one.
		const { value: next } = await order.evaluate(
			context([...failed, spawn('second', 5), ...query('second', 6, 7)]),
		);
		expect(next).toBe(true);
	});

	test('joins every agent of the call that a message ends', async () => {
		expect.assertions(1);

		const workers = [
			{ id: 'first', parentId: 'main', parentToolUseId: 'workflow' },
			{ id: 'second', parentId: 'main', parentToolUseId: 'workflow' },
		];
		const { value } = await order.evaluate(
			context(
				[
					asked('main', 'workflow', 0),
					done('main', 'workflow', 1),
					said('first', 'Nothing.', 2),
					...readRecords('second', 2, 3),
					ended('first', 3),
					ended('second', 4),
					{ ...said('main', 'Done.', 5), role: 'user', sender: 'task', ends: 'workflow' },
					...query('main', 6, 7),
				],
				{ threads: [MAIN, ...workers] },
			),
		);
		expect(value).toBe(true);
	});

	test('knows a report only once the agent got it and not while it waits', async () => {
		expect.assertions(2);

		const reported = [
			spawn('first', 0),
			...readRecords('first', 1, 2),
			said('first', 'Done.', 3),
		] as const;
		const report = {
			...said('main', 'Done.', 6),
			role: 'user',
			sender: 'first',
			queuedAt: at(3),
		} as const;
		const { value: early } = await order.evaluate(
			context([...reported, ...query('main', 4, 5), report]),
		);
		expect(early).toBe(false);

		const { value } = await order.evaluate(
			context([...reported, report, ...query('main', 7, 8)]),
		);
		expect(value).toBe(true);
	});

	test('ignores a message that its sender sent to another agent', async () => {
		expect.assertions(1);

		const { value } = await order.evaluate(
			context([
				spawn('first', 0),
				{ ...asked('first', 'note', 1), name: 'send_message' },
				{
					kind: 'thread',
					threadId: 'first',
					childId: 'second',
					phase: 'messaged',
					toolUseId: 'note',
					timestamp: at(1),
				},
				...readRecords('first', 2, 3),
				said('first', 'Done.', 4),
				// Without the receiver, this message could be the note.
				{ ...said('main', 'Done.', 5), role: 'user', sender: 'first' },
				...query('main', 6, 7),
			]),
		);
		expect(value).toBe(true);
	});

	test('learns from the first of two messages only what its sender knew then', async () => {
		expect.assertions(2);

		const twice = [
			spawn('first', 0),
			{ ...asked('first', 'note', 1), name: 'SendMessage', sends: true },
			...readRecords('first', 2, 3),
			said('first', 'Done.', 4),
			// Both messages arrive late.
			{ ...said('main', 'Note.', 5), role: 'user', sender: 'first' },
		] as const;
		const { value } = await order.evaluate(context([...twice, ...query('main', 6, 7)]));
		expect(value).toBe(false);

		const { value: both } = await order.evaluate(
			context([
				...twice,
				{ ...said('main', 'Done.', 6), role: 'user', sender: 'first' },
				...query('main', 7, 8),
			]),
		);
		expect(both).toBe(true);
	});

	test('requires one subagent to supply the whole order', async () => {
		expect.assertions(2);

		const within = order.within(WITHIN);
		const { value } = await within.evaluate(
			context([
				...readRecords('first', 1, 2),
				...readRecords('second', 1, 2),
				...query('second', 3, 4),
			]),
		);
		expect(value).toBe(true);

		const { value: split } = await within.evaluate(
			context([...readRecords('first', 1, 2), ...query('second', 3, 4)]),
		);
		expect(split).toBe(false);
	});

	test('selects the result that a step needs', async () => {
		expect.assertions(2);

		const strict = inOrder(READ_TOOL.requested.successful, WRITE_TOOL.requested);
		const write = { ...asked('main', 'write', 3), name: 'Write' };
		const { value } = await strict.evaluate(context([...readRecords('main', 1, 2), write]));
		expect(value).toBe(true);

		const failed = [asked('main', 'read', 1), { ...done('main', 'read', 2), success: false }];
		const { value: rejected } = await strict.evaluate(context([...failed, write]));
		expect(rejected).toBe(false);
	});

	test('uses the current Runtime mapping and reports an unavailable mapping', async () => {
		expect.assertions(4);

		const { requested: selected } = tool({ claude: 'Bash', codex: 'CommandExecution' });
		const trace = [
			{ ...asked('main', 'command', 1), name: 'CommandExecution' },
			done('main', 'command', 2),
			...query('main', 3, 4),
		];
		const portable = inOrder(selected, QUERY.requested);
		await expect(
			portable.evaluate(context(trace, { runtime: 'codex' })),
		).resolves.toMatchObject({
			value: true,
		});
		await expect(portable.evaluate(context(trace))).resolves.toMatchObject({
			value: false,
		});
		const { requested } = tool({ claude: 'Bash' });
		const missing = inOrder(requested, QUERY.requested);
		const { value, rationale } = await missing.evaluate(context(trace, { runtime: 'codex' }));
		expect(value).toBeNull();
		expect(rationale).toContain('`codex`');
	});

	test('finds no tool for a Runtime that has the name of an inherited property', async () => {
		expect.assertions(1);

		const { requested } = tool({ claude: 'Bash' });
		const { value } = await requested
			.times(0)
			.evaluate(context([asked('main', 'read', 1)], { runtime: 'constructor' }));
		expect(value).toBeNull();
	});
});

/** The call of the main agent that starts a subagent. */
function spawn(childId: string, second: number) {
	return { ...asked('main', `spawn-${childId}`, second), name: 'Agent', sends: true } as const;
}

function said(threadId: string, text: string, second: number) {
	return {
		kind: 'content',
		threadId,
		role: 'assistant',
		content: { type: 'text', text },
		timestamp: at(second),
	} satisfies SessionRecord;
}

function ended(childId: string, second: number) {
	return {
		kind: 'thread',
		threadId: childId,
		childId,
		phase: 'failed',
		timestamp: at(second),
	} satisfies SessionRecord;
}

describe('executions', () => {
	test('orders the operations of one script by their own times', async () => {
		expect.assertions(2);

		const order = inOrder(read('provider.md'), QUERY.completed);
		const script = [asked('main', 'script', 0)];
		const { value } = await order.evaluate(
			context([...script, ran('main', 'a', 1, 2), nested('main', 'b', 3, 4)]),
		);
		expect(value).toBe(true);

		const { value: overlapping } = await order.evaluate(
			context([...script, ran('main', 'a', 1, 3), nested('main', 'b', 2, 4)]),
		);
		expect(overlapping).toBe(false);
	});

	test('counts an operation that the agent did not request itself', async () => {
		expect.assertions(2);

		const ctx = context([nested('main', 'b', 1, 2)]);
		await expect(QUERY.completed.times(1).evaluate(ctx)).resolves.toMatchObject({
			value: true,
		});
		await expect(QUERY.requested.times(1).evaluate(ctx)).resolves.toMatchObject({
			value: false,
		});
	});

	test('does not count a text for the agent alone as an execution', async () => {
		expect.assertions(1);

		const { success: _, ...rejected } = done('main', 'read', 2);
		const ctx = context([asked('main', 'read', 1), rejected]);
		await expect(READ_TOOL.completed.times(0).evaluate(ctx)).resolves.toMatchObject({
			value: true,
		});
	});
});

/** A command that reads the file. */
function ran(threadId: string, toolUseId: string, start: number, end: number) {
	return {
		...done(threadId, toolUseId, end),
		name: 'CommandExecution',
		reads: ['provider.md'],
		startedAt: at(start),
		endedAt: at(end),
	} satisfies SessionRecord;
}

/** An MCP call of a script. */
function nested(threadId: string, toolUseId: string, start: number, end: number) {
	return {
		...done(threadId, toolUseId, end),
		name: 'McpToolCall',
		mcp: { server: 'data', tool: 'query' },
		startedAt: at(start),
		endedAt: at(end),
	} satisfies SessionRecord;
}

describe('counts', () => {
	test('counts direct children and all subagents', () => {
		expect.assertions(2);

		const nestedChild = { id: 'third', parentId: 'first' };
		const ctx = context([], { threads: [MAIN, FIRST, nestedChild] });
		expect(agent().used.within('main').times(1).evaluate(ctx)).toMatchObject({
			value: true,
		});
		expect(agent().used.times(2).evaluate(ctx)).toMatchObject({
			value: true,
		});
	});

	test('a missing parent only makes the scope uncertain when the name can match', () => {
		expect.assertions(3);
		const { used } = agent('reader');
		const ctx = context([], { threads: [MAIN, { id: 'child', agent: 'reader' }] });
		expect(used.times(1).evaluate(ctx)).toMatchObject({
			value: true,
		});
		expect(used.within('main').times(1).evaluate(ctx)).toMatchObject({
			value: null,
		});
		expect(agent('writer').used.within('main').times(0).evaluate(ctx)).toMatchObject({
			value: true,
		});
	});

	test('a known parent outside the selection rules out an unnamed child', () => {
		expect.assertions(2);
		const { used } = agent('reader');
		const ctx = context([], { threads: [MAIN, FIRST, { id: 'child', parentId: 'first' }] });
		expect(used.within('main').times(0).evaluate(ctx)).toMatchObject({
			value: true,
		});
		expect(used.within({ agentId: 'first' }).times(1).evaluate(ctx)).toMatchObject({
			value: null,
		});
	});

	test('counts the skills of the selected agents', () => {
		expect.assertions(2);

		const ctx = context([], { skills: ['first', 'second'] });
		const { used } = skill({ name: 'compact' });
		expect(used.times(2).evaluate(ctx)).toMatchObject({
			value: true,
		});
		expect(used.within('main').times(0).evaluate(ctx)).toMatchObject({
			value: true,
		});
	});

	test('cannot establish absence with a missing agent or an unknown result', async () => {
		expect.assertions(3);

		const ctx = context([asked('main', 'read', 1)]);
		await expect(READ_TOOL.requested.successful.times(0).evaluate(ctx)).resolves.toMatchObject({
			value: null,
		});
		await expect(
			READ.within({ agentId: 'missing' }).times(0).evaluate(ctx),
		).resolves.toMatchObject({
			value: null,
		});

		const trace = createTrace({
			session: { errors: [] },
			transcript: [],
			agents: [],
			gaps: [],
		});
		await expect(
			READ.within('main')
				.times(0)
				.evaluate({ ...ctx, trace }),
		).resolves.toMatchObject({ value: null });
	});

	test('a missing transcript only blocks absence checks in affected scopes', async () => {
		expect.assertions(4);

		const ctx = context([...readRecords('first', 1, 2), ...query('first', 3, 4)], {
			threads: [MAIN, FIRST, { id: 'lost', parentId: 'main' }],
			gaps: [{ kind: 'missing-transcript', agentId: 'lost' }],
		});
		await expect(READ.within('main').times(0).evaluate(ctx)).resolves.toMatchObject({
			value: true,
		});
		await expect(WRITE_TOOL.requested.times(0).evaluate(ctx)).resolves.toMatchObject({
			value: null,
		});
		expect(agent('reader').used.within('main').times(0).evaluate(ctx)).toMatchObject({
			value: null,
		});
		await expect(
			inOrder(READ, QUERY.requested).within(WITHIN).evaluate(ctx),
		).resolves.toMatchObject({
			value: true,
		});
	});

	test('compares the full interval of possible counts against the required count', async () => {
		expect.assertions(3);
		const ctx = context([...readRecords('main', 1, 2), asked('main', 'other-read', 3)]);
		const { successful } = READ_TOOL.requested;
		await expect(successful.evaluate(ctx)).resolves.toMatchObject({
			value: true,
		});
		await expect(successful.times(1).evaluate(ctx)).resolves.toMatchObject({
			value: null,
		});
		await expect(successful.times(3).evaluate(ctx)).resolves.toMatchObject({
			value: false,
		});
	});

	test('an input mismatch rules out a request of unknown status', async () => {
		expect.assertions(1);
		const ctx = context([asked('main', 'read', 1)]);
		const { requested } = READ_TOOL.withInput({ path: 'other.md' });
		await expect(requested.failed.times(0).evaluate(ctx)).resolves.toMatchObject({
			value: true,
		});
	});
});

function readRecords(threadId: string, start: number, end: number) {
	return [
		asked(threadId, `read-${threadId}`, start),
		done(threadId, `read-${threadId}`, end),
	] as const;
}

function query(threadId: string, start: number, end: number) {
	const id = `query-${threadId}`;
	return [
		{ ...asked(threadId, id, start), name: 'native', mcp: { server: 'data', tool: 'query' } },
		done(threadId, id, end),
	] as const;
}

function done(threadId: string, toolUseId: string, second: number) {
	return {
		kind: 'completion',
		threadId,
		toolUseId,
		success: true,
		timestamp: at(second),
	} satisfies SessionRecord;
}

describe('fake Servers', () => {
	const call = {
		attempt: 1,
		dispatchedAt: at(1),
		returnedAt: at(2),
		input: {},
		result: { type: 'text', text: 'ok' },
	} as const;
	const calls = {
		b: { search: [{ ...call, toolUseId: 'two', dispatch: 2, returned: 3 }] },
		a: { search: [{ ...call, toolUseId: 'one', dispatch: 1, returned: 4 }] },
	};
	type Received = typeof first;
	const { received: first } = tool({ server: 'a', name: 'search' });
	const { received: second } = tool({ server: 'b', name: 'search' });

	test('counts Markdown matches on individual text results', async () => {
		expect.assertions(1);
		const results = [
			{ type: 'text', text: '**Hello** World' },
			{ type: 'error', text: 'Hello World' },
			{ type: 'text', text: 'Hello' },
			{ type: 'text', text: 'World' },
		] as const;
		const search = results.map((result, index) => ({
			attempt: 1,
			dispatchedAt: at(index * 2),
			returnedAt: at(index * 2 + 1),
			input: {},
			result,
			dispatch: index + 1,
			returned: index + 1,
		}));
		const greeting = first.withResult(isGreeting);
		await expect(
			greeting.times(1).evaluate(context([], { calls: { a: { search } } })),
		).resolves.toMatchObject({ value: true });
	});

	test('orders parallel agents by the acceptance at the servers', async () => {
		expect.assertions(2);

		const ctx = context([asked('first', 'one', 1), asked('second', 'two', 2)], { calls });
		await expect(inDispatchOrder(first, second).evaluate(ctx)).resolves.toMatchObject({
			value: true,
		});
		await expect(inReturnOrder(first, second).evaluate(ctx)).resolves.toMatchObject({
			value: false,
		});
	});

	test('lists the calls of one tool', () => {
		expect.assertions(1);

		const { trace } = context([], { calls });
		// @ts-expect-error -- `asc sync` types the servers of a suite
		expect(callsTo(trace, 'a', 'search')).toMatchObject([{ dispatch: 1 }]);
	});

	test('matches Fake Server input and results without the Harness transcript', async () => {
		expect.assertions(2);
		const { received } = tool({ server: 'a', name: 'search' }).withInput({});
		const ctx = context([], {
			calls,
			gaps: [{ kind: 'missing-transcript', agentId: 'first' }],
		});
		await expect(
			received.withResult({ type: 'text', text: 'ok' }).evaluate(ctx),
		).resolves.toMatchObject({
			value: true,
		});
		await expect(received.withResult({ type: 'error' }).evaluate(ctx)).resolves.toMatchObject({
			value: false,
		});
	});

	test('separates causal and Fake Server order occurrences', () => {
		expect.assertions(0);
		type Accepts<Step> = (first: Step, second: Step) => void;
		type Requested = typeof requested;
		const requested = read();
		type Count = typeof count;
		const count = READ.times(1);
		expectTypeOf(inOrder).toBeCallableWith(requested, requested);
		expectTypeOf(inDispatchOrder).not.toExtend<Accepts<Requested>>();
		expectTypeOf(inOrder).not.toExtend<Accepts<Received>>();
		expectTypeOf(inReturnOrder).toBeCallableWith(first, second);
		expectTypeOf(inOrder).not.toExtend<Accepts<Count>>();
		expectTypeOf(tool('Read')).not.toHaveProperty('received');
		expectTypeOf(first).not.toHaveProperty('within');
	});
});

function isGreeting(result: CallResult<unknown>) {
	return result.type === 'text' && textContent(result.text) === 'Hello World';
}

function context(
	records: Iterable<SessionRecord>,
	{ threads = THREADS, skills = [], gaps = [], calls = {}, runtime = 'claude' }: Session = {},
) {
	const builder = new TranscriptBuilder();
	for (const record of records) builder.add(record);

	const { transcript, agents } = builder.finish({
		main: 'main',
		threads,
		invoked: skills.map(threadId => ({ kind: 'skill', name: 'compact', threadId })),
		calls,
	});
	return {
		runtime,
		trace: createTrace({ session: { errors: [] }, main: 'main', transcript, agents, gaps }),
		workspace: {
			initial: NO_FILES,
			start: NO_FILES,
			end: NO_FILES,
			root: 'unused',
			changes: [],
		},
		db: new Map<string, Database>(),
	} satisfies GradeContext;
}

function asked(threadId: string, toolUseId: string, second: number) {
	return {
		kind: 'request',
		threadId,
		toolUseId,
		name: 'Read',
		format: 'json',
		input: { path: 'provider.md' },
		timestamp: at(second),
	} satisfies SessionRecord;
}

function at(second: number) {
	return `2026-01-01T00:00:0${second}.000Z`;
}

interface Session {
	readonly runtime?: GradeContext['runtime'];
	readonly threads?: readonly Thread[];
	/** The IDs of the agents that ran `compact`. */
	readonly skills?: readonly string[];
	readonly gaps?: readonly EvidenceGap[];
	readonly calls?: Record<string, Record<string, CallRecord<unknown, unknown>[]>>;
}
