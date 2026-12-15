import type { JsonValue } from 'type-fest';
import { z } from 'zod';

// The Store has already parsed JSON. Only the fields used by this adapter need a schema.
const Value = z.custom<JsonValue>(value => typeof value !== 'undefined');
const Block = z.discriminatedUnion('type', [
	z.looseObject({ type: z.literal('tool_use'), id: z.string(), name: z.string(), input: Value }),
	z.looseObject({
		type: z.literal('tool_result'),
		tool_use_id: z.string(),
		content: Value.exactOptional(),
		is_error: z.boolean().nullish(),
	}),
	z.looseObject({ type: z.literal('text'), text: z.string() }),
	z.looseObject({ type: z.literal('thinking'), thinking: z.string() }),
]);

const Entry = z.discriminatedUnion('type', [
	z.looseObject({
		type: z.enum(['assistant', 'user']),
		message: z.looseObject({
			id: z.string().nullish(),
			// Preserve the position of an unfamiliar block without dropping its siblings.
			content: z.union([
				z.string(),
				z.array(
					z.union([
						Block,
						Value.transform(value => ({ type: 'unknown' as const, value })),
					]),
				),
			]),
		}),
		parent_tool_use_id: z.string().nullish(),
		agent_id: z.string().nullish(),
		subagent_type: z.string().nullish(),
		timestamp: z.string().nullish(),
		tool_use_result: Value.exactOptional(),
	}),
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
		status: z.string().nullish(),
	}),
]);
type Entry = z.infer<typeof Entry>;

export function decode(value: JsonValue) {
	let parsed: Entry;
	try {
		parsed = Entry.parse(value);
	} catch (error) {
		if (error instanceof z.ZodError) return { kind: 'unknown' as const, value };
		throw error;
	}

	return parsed.type === 'system'
		? { kind: 'task' as const, taskId: parsed.task_id, origin: parsed, value }
		: {
				kind: parsed.type,
				message: parsed.message,
				nativeResult: unambiguousResult(parsed),
				origin: parsed,
				value,
			};
}

/** The SDK supplies one structured output per message without a Tool ID. */
function unambiguousResult({
	message: { content },
	tool_use_result,
}: Exclude<Entry, { type: 'system' }>) {
	if (typeof tool_use_result === 'undefined' || typeof content === 'string') return;

	const first = content.findIndex(block => block.type === 'tool_result');
	if (first === -1) return;

	const last = content.findLastIndex(block => block.type === 'tool_result');
	if (first === last) return tool_use_result;
}

export type ClaudeEntry = ReturnType<typeof decode>;
