import { listsTag, openUnion, parseListed } from '@ascendo/adapter/evidence';
import { z } from 'zod';

import { roleOf } from './events.ts';

const Text = z.looseObject({ type: z.literal('text'), text: z.string() });
const Source = z.discriminatedUnion('type', [
	z.looseObject({ type: z.literal('base64'), media_type: z.string(), data: z.string() }),
]);
/** An image or a document for the model. A URL or a file ID holds no bytes. */
const File = z.looseObject({
	type: z.enum(['image', 'document']),
	title: z.string().nullish(),
	source: openUnion(Source),
});
const ResultPart = z.discriminatedUnion('type', [
	Text,
	File,
	// A search for deferred tools returns one reference for each tool that it loads.
	z.looseObject({ type: z.literal('tool_reference'), tool_name: z.string() }),
	z.looseObject({ type: z.literal('resource_link'), uri: z.string() }),
]);
const Block = z.discriminatedUnion('type', [
	z.looseObject({
		type: z.literal('tool_use'),
		id: z.string(),
		name: z.string(),
		input: z.unknown(),
	}),
	z.looseObject({
		type: z.literal('tool_result'),
		tool_use_id: z.string(),
		content: z.union([z.string(), z.array(openUnion(ResultPart))]).exactOptional(),
		is_error: z.boolean().nullish(),
	}),
	Text,
	File,
	z.looseObject({ type: z.literal('thinking'), thinking: z.string() }),
]);

const SystemEntry = z.discriminatedUnion('subtype', [
	z.looseObject({
		type: z.literal('system'),
		subtype: z.enum(['task_started', 'task_notification']),
		task_id: z.string(),
		task_type: z.string().nullish(),
		tool_use_id: z.string().nullish(),
		parent_task_id: z.string().nullish(),
		subagent_type: z.string().nullish(),
		spawn_depth: z.number().nullish(),
		run_id: z.string().nullish(),
		description: z.string().nullish(),
		status: z.string().nullish(),
		written_at: z.string().nullish(),
	}),
	z.looseObject({
		type: z.literal('system'),
		subtype: z.literal('hook_started'),
		hook_event: z.string(),
	}),
	z.looseObject({
		type: z.literal('system'),
		subtype: z.literal('task_updated'),
		task_id: z.string(),
		patch: z.looseObject({ end_time: z.number().nullish() }),
	}),
	z.looseObject({
		type: z.literal('system'),
		subtype: z.literal('task_progress'),
		tool_use_id: z.string().nullish(),
		written_at: z.string().nullish(),
		/** The agents that a `Workflow` started. */
		workflow_progress: z
			.array(
				z.looseObject({
					type: z.string(),
					agentId: z.string().nullish(),
					agentType: z.string().nullish(),
					label: z.string().nullish(),
					state: z.string().nullish(),
					model: z.string().nullish(),
					attempt: z.int().positive().nullish(),
					queuedAt: z.number().nullish(),
					startedAt: z.number().nullish(),
					durationMs: z.number().nullish(),
				}),
			)
			.nullish(),
	}),
	z.looseObject({
		type: z.literal('system'),
		subtype: z.literal('compact_boundary'),
		parent_tool_use_id: z.string().nullish(),
		timestamp: z.string().nullish(),
		compact_metadata: z.looseObject({ duration_ms: z.number().nullish() }).nullish(),
	}),
	z.looseObject({
		type: z.literal('system'),
		subtype: z.literal('permission_denied'),
		tool_use_id: z.string(),
		decision_reason_type: z.string().nullish(),
		decision_reason: z.string().nullish(),
	}),
]);

/** Each tool has a shape of its own. */
const ToolUseResult = z.union([
	z.looseObject({
		interrupted: z.boolean().nullish(),
		/** What a read returned. */
		file: z
			.looseObject({
				content: z.unknown().exactOptional(),
				base64: z.unknown().exactOptional(),
			})
			.exactOptional(),
	}),
	z.unknown().transform(() => null),
]);

type HookInput = z.infer<typeof HookInput>;
const HookInput = z.looseObject({
	hook_event_name: z.string(),
	tool_input: z.unknown().exactOptional(),
	tool_response: z.unknown().exactOptional(),
	error: z.string().exactOptional(),
});

const Entry = z.discriminatedUnion('type', [
	z.looseObject({
		type: z.enum(['assistant', 'user']),
		message: z.looseObject({
			id: z.string().nullish(),
			content: z.union([z.string(), z.array(openUnion(Block))]),
		}),
		uuid: z.string().nullish(),
		parent_tool_use_id: z.string().nullish(),
		agent_id: z.string().nullish(),
		subagent_type: z.string().nullish(),
		timestamp: z.string().nullish(),
		/** When the message began to wait for the model. */
		queuedAt: z.string().nullish(),
		/** The message that follows this one. The stream left this one out. */
		before: z.string().nullish(),
		/** Who wrote the message. Only the prompt of the suite is `human`. */
		origin: z
			.looseObject({
				kind: z.string(),
				from: z.string().nullish(),
				runId: z.string().nullish(),
			})
			.nullish(),
		/** Why the API gave no reply. */
		error: z.string().nullish(),
		/** The IDs of the messages that this one replaces. */
		supersedes: z.array(z.string()).nullish(),
		/** An interrupt cut the message off. */
		aborted: z.boolean().nullish(),
		/** Whether each result came from a call that Claude Code let run. */
		tool_result_meta: z
			.array(
				z.looseObject({
					id: z.string(),
					permission_decision: z
						.looseObject({ decision: z.string(), reason_type: z.string().nullish() })
						.nullish(),
				}),
			)
			.nullish(),
		// Only a shell command reports whether it was cut off. Other tools give any value.
		tool_use_result: ToolUseResult.exactOptional(),
	}),
	/** What a hook of Ascendo got. The stream does not show it. */
	z.looseObject({
		type: z.literal('hook'),
		input: HookInput,
	}),
	/** A line of the Harness itself. */
	z.looseObject({
		type: z.literal('context'),
		label: z.string(),
		text: z.string(),
		uuid: z.string(),
		agent_id: z.string().nullish(),
		timestamp: z.string().nullish(),
		before: z.string().nullish(),
	}),
	z.looseObject({
		type: z.literal('result'),
		subtype: z.string().nullish(),
		is_error: z.boolean().nullish(),
		terminal_reason: z.string().nullish(),
		duration_ms: z.number().nullish(),
		written_at: z.string().nullish(),
		permission_denials: z.array(z.looseObject({ tool_use_id: z.string() })),
	}),
]);
const Tagged = z.looseObject({ type: z.string(), subtype: z.string().nullish() });

export type ClaudeEntry = ReturnType<typeof decode>;

export function decode(value: unknown) {
	const { type, subtype } = Tagged.parse(value);
	if (type === 'system' && typeof subtype === 'string' && listsTag(SystemEntry, subtype)) {
		return decodeSystem(value);
	}

	const entry = parseListed(Entry, value);
	if (typeof entry === 'undefined') return { kind: 'unknown' as const };
	switch (entry.type) {
		case 'result':
			return {
				kind: entry.type,
				denied: entry.permission_denials.map(({ tool_use_id: id }) => id),
				result: entry,
			};
		case 'context':
			return { kind: entry.type, origin: entry };
		case 'hook':
			return decodeHook(entry.input);
		case 'assistant':
		case 'user':
			return { kind: entry.type, message: entry.message, origin: entry };
	}
}

/** The input of a callback of the session. The stream already shows whatever only names something. */
function decodeHook({
	hook_event_name: event,
	tool_input: input,
	tool_response: output,
	error,
}: HookInput) {
	switch (roleOf(event)) {
		case 'call':
			return { kind: 'hidden' as const, input, output: output ?? error ?? null };
		case 'report':
			return { kind: 'hook' as const, event };
		case 'name':
			return { kind: 'unknown' as const };
	}
}

function decodeSystem(value: unknown) {
	const entry = SystemEntry.parse(value);
	switch (entry.subtype) {
		case 'hook_started':
			return { kind: 'hook' as const, event: entry.hook_event };
		case 'compact_boundary':
			return { kind: 'compaction' as const, origin: entry };
		case 'permission_denied':
			return { kind: 'denial' as const, denial: entry };
		case 'task_updated':
			return { kind: 'ended' as const, taskId: entry.task_id, at: entry.patch.end_time };
		case 'task_progress':
			return { kind: 'progress' as const, progress: entry };
		case 'task_started':
		case 'task_notification':
			return { kind: 'task' as const, taskId: entry.task_id, origin: entry };
	}
}

export type Fact = z.infer<typeof Fact>;
/**
 * What only the history of a thread tells. The stream reports a reply before it ends. Only the history
 * holds its final tokens and the reason that it stopped.
 */
const Fact = z.discriminatedUnion('type', [
	z.looseObject({
		type: z.literal('assistant'),
		uuid: z.string(),
		timestamp: z.string().nullish(),
		/** How long the model wrote the block. */
		thinkingDurationMs: z.number().nullish(),
		toolInputStreamMs: z.number().nullish(),
		/** The `api-request` that the block answers. */
		requestRef: z.string().nullish(),
		effort: z.string().nullish(),
		attributionSkill: z.string().nullish(),
		attributionPlugin: z.string().nullish(),
		attributionAgent: z.string().nullish(),
		message: z.looseObject({
			id: z.string(),
			model: z.string(),
			stop_reason: z.string().nullish(),
			usage: z.looseObject({
				input_tokens: z.number(),
				output_tokens: z.number(),
				cache_read_input_tokens: z.number(),
				cache_creation_input_tokens: z.number(),
				output_tokens_details: z
					.looseObject({ thinking_tokens: z.number().nullish() })
					.nullish(),
			}),
		}),
	}),
	/** Claude Code called the model. */
	z.looseObject({ type: z.literal('api-request'), id: z.string(), timestamp: z.string() }),
	/** Claude Code writes this before it runs a tool that can change something. */
	z.looseObject({
		type: z.literal('call-started'),
		toolUseId: z.string(),
		timestamp: z.string(),
	}),
	z.looseObject({
		type: z.literal('user'),
		uuid: z.string(),
		timestamp: z.string(),
		/** Present only for a message that began a turn. */
		sentAtMs: z.number(),
	}),
]);

/** Null for any other line of the history. */
export function decodeFact(value: unknown) {
	try {
		return Fact.parse(value);
	} catch (error) {
		if (error instanceof z.ZodError) return null;
		throw error;
	}
}
