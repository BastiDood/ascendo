import { listsTag, openUnion } from '@ascendo/adapter/evidence';
import { z } from 'zod';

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
		timestamp: z.string().nullish(),
		/** What a background subagent told the thread that started it. */
		handback_report: z.looseObject({ text: z.string() }).nullish(),
	}),
	z.looseObject({
		type: z.literal('system'),
		subtype: z.literal('compact_boundary'),
		parent_tool_use_id: z.string().nullish(),
		timestamp: z.string().nullish(),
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
	z.looseObject({ interrupted: z.boolean().nullish() }),
	z.unknown().transform(() => null),
]);

const Entry = z.discriminatedUnion('type', [
	z.looseObject({
		type: z.enum(['assistant', 'user']),
		message: z.looseObject({
			id: z.string().nullish(),
			content: z.union([z.string(), z.array(openUnion(Block))]),
		}),
		parent_tool_use_id: z.string().nullish(),
		agent_id: z.string().nullish(),
		subagent_type: z.string().nullish(),
		timestamp: z.string().nullish(),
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
	z.looseObject({
		type: z.literal('result'),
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
	if (!listsTag(Entry, type)) return { kind: 'unknown' as const };

	const entry = Entry.parse(value);
	switch (entry.type) {
		case 'result':
			return {
				kind: entry.type,
				denied: entry.permission_denials.map(({ tool_use_id: id }) => id),
			};
		case 'assistant':
		case 'user':
			return { kind: entry.type, message: entry.message, origin: entry };
	}
}

function decodeSystem(value: unknown) {
	const entry = SystemEntry.parse(value);
	switch (entry.subtype) {
		case 'compact_boundary':
			return { kind: 'compaction' as const, origin: entry };
		case 'permission_denied':
			return { kind: 'denial' as const, denial: entry };
		case 'task_started':
		case 'task_notification':
			return { kind: 'task' as const, taskId: entry.task_id, origin: entry };
	}
}

/**
 * A reply in the history of a thread. The stream reports a reply before it ends. Only the history
 * holds its final tokens and the reason that it stopped.
 */
const Reply = z.looseObject({
	type: z.literal('assistant'),
	effort: z.string().nullish(),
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
});
export type Reply = NonNullable<ReturnType<typeof decodeReply>>;

/** Null for any other line of the history. */
export function decodeReply(value: unknown) {
	try {
		const { effort, message } = Reply.parse(value);
		return { ...message, effort };
	} catch (error) {
		if (error instanceof z.ZodError) return null;
		throw error;
	}
}
