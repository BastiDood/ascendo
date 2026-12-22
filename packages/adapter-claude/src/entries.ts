import { listsTag, openUnion } from '@ascendo/adapter/evidence';
import { z } from 'zod';

const Value = z.json();
const Text = z.looseObject({ type: z.literal('text'), text: z.string() });
const Source = z.discriminatedUnion('type', [
	z.looseObject({ type: z.literal('base64'), media_type: z.string(), data: z.string() }),
]);
/** An image or a document for the model. A URL or a file ID holds no bytes. */
const File = z
	.looseObject({
		type: z.enum(['image', 'document']),
		title: z.string().nullish(),
		source: openUnion(Source),
	})
	.catchall(Value);
const ResultPart = z.discriminatedUnion('type', [
	Text,
	File,
	// A search for deferred tools returns one reference for each tool that it loads.
	z.looseObject({ type: z.literal('tool_reference'), tool_name: z.string() }),
]);
const Block = z.discriminatedUnion('type', [
	z.looseObject({ type: z.literal('tool_use'), id: z.string(), name: z.string(), input: Value }),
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
		status: z.string().nullish(),
	}),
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
	}),
]);
const Tagged = z.looseObject({ type: z.string(), subtype: z.string().nullish() });

export type ClaudeEntry = ReturnType<typeof decode>;

export function decode(value: unknown) {
	const { type, subtype } = Tagged.parse(value);
	if (type === 'system' && typeof subtype === 'string' && listsTag(SystemEntry, subtype)) {
		const origin = SystemEntry.parse(value);
		return { kind: 'task' as const, taskId: origin.task_id, origin };
	}
	if (!listsTag(Entry, type)) return { kind: 'unknown' as const };

	const origin = Entry.parse(value);
	return { kind: origin.type, message: origin.message, origin };
}
