import type { Activity, EvidenceGap, OutputPart, Thread, TraceEvent } from '@ascendo/core';
import { z } from 'zod';

const Value = z.json();
const Tool = z.strictObject({ server: z.string(), tool: z.string() });
const Position = z.strictObject({
	source: z.discriminatedUnion('kind', [
		z.strictObject({ kind: z.literal('log') }),
		z.strictObject({ kind: z.literal('transcript'), id: z.string() }),
	]),
	line: z.int().positive(),
	block: z.int().nonnegative(),
});

const observation = {
	position: Position,
	threadId: z.string().exactOptional(),
	parentToolUseId: z.string().exactOptional(),
	messageId: z.string().exactOptional(),
	timestamp: z.string().exactOptional(),
	turnId: z.string().exactOptional(),
	startedAtMs: z.number().exactOptional(),
	completedAtMs: z.number().exactOptional(),
};

const Actions = z.array(z.strictObject({ type: z.literal('read'), path: z.string() }));
const request = {
	...observation,
	kind: z.literal('request'),
	toolUseId: z.string(),
	name: z.string(),
	namespace: z.string().exactOptional(),
	actions: Actions.exactOptional(),
	mcp: Tool.exactOptional(),
};

const Opaque = z.strictObject({
	type: z.literal('opaque'),
	tag: z.string().exactOptional(),
	bytes: z.int().nonnegative(),
	digest: z.string(),
});

const Blob = z.strictObject({
	type: z.literal('blob'),
	path: z.string(),
	mediaType: z.string(),
	name: z.string().exactOptional(),
	bytes: z.int().nonnegative(),
	digest: z.string(),
});

const Output = z.discriminatedUnion('type', [
	z.strictObject({ type: z.literal('text'), text: z.string() }),
	z.strictObject({ type: z.literal('structured'), value: Value }),
	Blob,
	Opaque,
]) satisfies z.ZodType<OutputPart>;

/** One line of the stored events. The Harness wrote it when the Session ended. */
export const StoredEvent = z.discriminatedUnion('kind', [
	z.discriminatedUnion('format', [
		z.strictObject({
			...request,
			format: z.literal('json'),
			input: Value,
			inputText: z.string().exactOptional(),
		}),
		z.strictObject({ ...request, format: z.literal('text'), input: z.string() }),
		z.strictObject({
			...request,
			format: z.literal('invalid-json'),
			input: z.string(),
			inputText: z.string(),
		}),
	]),
	z.strictObject({
		...observation,
		kind: z.literal('completion'),
		toolUseId: z.string(),
		actions: Actions.exactOptional(),
		output: z.array(Output).exactOptional(),
		success: z.boolean().exactOptional(),
		status: z.string().exactOptional(),
		permission: z
			.strictObject({
				decision: z.enum(['allowed', 'denied']),
				by: z.string().exactOptional(),
				reason: z.string().exactOptional(),
			})
			.exactOptional(),
		interrupted: z.literal(true).exactOptional(),
		exitCode: z.number().exactOptional(),
		name: z.string().exactOptional(),
		input: Value.exactOptional(),
		mcp: Tool.exactOptional(),
	}),
	z.strictObject({
		...observation,
		kind: z.literal('agent'),
		phase: z.enum([
			'started',
			'resumed',
			'interacted',
			'interrupted',
			'completed',
			'failed',
			'stopped',
		]),
		agentId: z.string(),
		runId: z.string().exactOptional(),
		nativePhase: z.string().exactOptional(),
		toolUseId: z.string().exactOptional(),
		agent: z.string().exactOptional(),
	}),
	z.strictObject({
		...observation,
		kind: z.literal('content'),
		role: z.enum(['user', 'assistant']),
		phase: z.enum(['commentary', 'partial_answer', 'final_answer']).exactOptional(),
		sender: z.string().exactOptional(),
		content: z.discriminatedUnion('type', [
			z.strictObject({
				type: z.enum(['text', 'thinking', 'reasoning_summary']),
				text: z.string(),
			}),
			Blob,
			Opaque,
		]),
	}),
	z.strictObject({ ...observation, kind: z.literal('compaction') }),
]) satisfies z.ZodType<TraceEvent>;

const Tokens = z.strictObject({
	inputTokens: z.number(),
	outputTokens: z.number(),
	cacheReadInputTokens: z.number(),
	cacheCreationInputTokens: z.number(),
});

/** The threads and the gaps of the activity. The events have a file of their own. */
export const StoredActivity = z.strictObject({
	threads: z.array(
		z.strictObject({
			id: z.string(),
			parentId: z.string().exactOptional(),
			parentToolUseId: z.string().exactOptional(),
			agent: z.string().exactOptional(),
			path: z.string().exactOptional(),
			forkedFrom: z.string().exactOptional(),
			effort: z.string().exactOptional(),
			task: z.string().exactOptional(),
			usage: z.record(z.string(), Tokens).exactOptional(),
			reasoningTokens: z.number().exactOptional(),
			replies: z.int().positive().exactOptional(),
		}) satisfies z.ZodType<Thread>,
	),
	gaps: z.array(
		z.discriminatedUnion('kind', [
			z.strictObject({ kind: z.literal('missing-main-thread') }),
			z.strictObject({ kind: z.literal('unknown-thread'), toolUseId: z.string() }),
			z.strictObject({
				kind: z.enum([
					'missing-transcript',
					'unknown-history-boundary',
					'unlinked-transcript',
				]),
				threadId: z.string(),
			}),
		]) satisfies z.ZodType<EvidenceGap>,
	),
}) satisfies z.ZodType<Pick<Activity, 'threads' | 'gaps'>>;
