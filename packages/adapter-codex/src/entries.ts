import { listsTag, openUnion } from '@ascendo/adapter/evidence';
import { z } from 'zod';

const Tagged = z.object({ type: z.string() });
const Id = z.string().nullish();
const InputText = z.looseObject({ type: z.literal('input_text'), text: z.string() });
const TextPart = z.looseObject({ type: z.enum(['input_text', 'output_text']), text: z.string() });
const BASE64 = ';base64';
const ImagePart = z
	.looseObject({ type: z.literal('input_image'), image_url: Id })
	.transform(part => {
		const file = inlineFile(part.image_url);
		return file === null
			? { type: 'remote' as const, value: part }
			: { type: part.type, image_url: file };
	});
const AudioPart = z
	.looseObject({ type: z.literal('input_audio'), audio_url: Id })
	.transform(part => {
		const file = inlineFile(part.audio_url);
		return file === null
			? { type: 'remote' as const, value: part }
			: { type: part.type, audio_url: file };
	});

/**
 * Codex inlines a file as `data:<media type>;base64,<data>`. Null for any other URL and for an
 * uploaded file, which has an ID instead of bytes.
 */
function inlineFile(url: z.infer<typeof Id>) {
	if (typeof url !== 'string') return null;

	const comma = url.indexOf(',');
	const head = url.slice(0, comma);
	return comma === -1 || !head.startsWith('data:') || !head.endsWith(BASE64)
		? null
		: { data: url.slice(comma + 1), mediaType: head.slice('data:'.length, -BASE64.length) };
}

const MessagePart = z.discriminatedUnion('type', [TextPart, ImagePart]);
const MessageParts = z.array(openUnion(MessagePart)).nullish();
const SummaryPart = z.discriminatedUnion('type', [
	z.looseObject({ ...TextPart.shape, type: z.literal('summary_text') }),
]);
const SummaryParts = z.array(openUnion(SummaryPart)).nullish();
const ReasoningPart = z.discriminatedUnion('type', [
	z.looseObject({ ...TextPart.shape, type: z.enum(['reasoning_text', 'text']) }),
]);
const ReasoningParts = z.array(openUnion(ReasoningPart)).nullish();

export const Meta = z.looseObject({
	id: z.string(),
	subagent_history_start_ordinal: z.int().nonnegative().exactOptional(),
	forked_from_id: Id,
	parent_thread_id: Id,
	agent_role: Id,
	agent_path: Id,
});

const OutputItem = z.discriminatedUnion('type', [InputText, ImagePart, AudioPart]);
/** The output of a tool call: the text itself or its content items. */
const Output = z.union([z.string(), z.array(openUnion(OutputItem))]);

/**
 * An item that holds a tool call or its output. A `response_item` line holds an item of the history.
 * An `item_completed` event holds a step of a turn. Code mode runs each shell command inside the
 * `exec` tool. Only the `CommandExecution` step of that command records the command, its working
 * directory, and its full output.
 */
const Response = z.discriminatedUnion('type', [
	z.looseObject({
		type: z.literal('function_call'),
		call_id: Id,
		namespace: Id,
		name: z.string(),
		arguments: z.string(),
	}),
	z.looseObject({
		type: z.literal('custom_tool_call'),
		namespace: Id,
		call_id: Id,
		name: z.string(),
		input: z.string(),
	}),
	z.looseObject({
		type: z.literal('local_shell_call'),
		call_id: Id,
		id: Id,
		action: z.unknown(),
	}),
	z.looseObject({ type: z.literal('web_search_call'), action: z.unknown().exactOptional() }),
	z.looseObject({ type: z.literal('function_call_output'), call_id: Id, output: Output }),
	z.looseObject({ type: z.literal('custom_tool_call_output'), call_id: Id, output: Output }),
	z.looseObject({
		type: z.literal('message'),
		id: Id,
		role: z.string(),
		phase: z.string().nullish(),
		content: MessageParts,
		internal_chat_message_metadata_passthrough: z
			.looseObject({ content_item_kinds: z.array(z.string()).nullish() })
			.nullish(),
	}),
	/** What another thread sent to this one, such as the report of a subagent. */
	z.looseObject({ type: z.literal('agent_message'), id: Id, author: Id, content: MessageParts }),
	z.looseObject({
		type: z.literal('reasoning'),
		id: Id,
		summary: SummaryParts,
		content: ReasoningParts,
	}),
]);
export type Response = z.infer<typeof Response>;

/** The content blocks of MCP with bytes or text. */
const McpPart = z.discriminatedUnion('type', [
	z.looseObject({ type: z.literal('text'), text: z.string() }),
	z.looseObject({ type: z.literal('resource_link'), uri: z.string() }),
	z.looseObject({
		type: z.enum(['image', 'audio']),
		data: z.string(),
		mimeType: z.string(),
	}),
]);

const Command = { cmd: z.string() };
const ParsedCommand = z.discriminatedUnion('type', [
	z.looseObject({ ...Command, type: z.literal('read'), name: z.string(), path: z.string() }),
	z.looseObject({ ...Command, type: z.literal('list_files'), path: z.string().nullish() }),
	z.looseObject({
		...Command,
		type: z.literal('search'),
		query: z.string().nullish(),
		path: z.string().nullish(),
	}),
]);

const Operation = z.discriminatedUnion('type', [
	z.looseObject({
		type: z.literal('WebSearch'),
		id: Id,
		query: z.string(),
		action: z.unknown(),
		results: z.array(z.unknown()).exactOptional(),
	}),
	z.looseObject({
		type: z.literal('CommandExecution'),
		id: Id,
		status: z.string(),
		exit_code: z.number().nullish(),
		command: z.array(z.string()),
		parsed_cmd: z.array(openUnion(ParsedCommand)).nullish(),
		cwd: z.string(),
		aggregated_output: z.string().nullish(),
	}),

	z.object({
		type: z.literal('McpToolCall'),
		id: Id,
		status: Id,
		server: Id,
		tool: Id,
		result: z
			.looseObject({
				content: z.array(openUnion(McpPart)),
				structuredContent: z.unknown().nullish(),
			})
			.nullish(),
		error: z.looseObject({ message: z.string() }).nullish(),
	}),
	z.looseObject({
		type: z.literal('FileChange'),
		id: Id,
		status: Id,
		changes: z.unknown().exactOptional(),
		stdout: z.string().nullish(),
		stderr: z.string().nullish(),
	}),
	z.looseObject({ type: z.literal('ContextCompaction'), id: Id }),
	z.looseObject({ type: z.literal('ImageView'), id: Id, path: z.string() }),
	/** Only their times count. A `response_item` holds the text. */
	z.looseObject({ type: z.enum(['Reasoning', 'AgentMessage']), id: Id }),
	z.looseObject({
		type: z.literal('SubAgentActivity'),
		id: Id,
		kind: Id,
		agent_thread_id: Id,
		model: Id,
	}),
]);
export type Operation = z.infer<typeof Operation>;

const Completed = z.looseObject({
	item: z.looseObject({ ...Tagged.shape, arguments: z.unknown().exactOptional() }),
	turn_id: Id,
	started_at_ms: z.number().nullish(),
	completed_at_ms: z.number().nullish(),
});

export const Line = z.object({ ...Tagged.shape, payload: z.unknown() });
export type RolloutLine = z.infer<typeof Line>;

/** Only the part of a rollout at or after its first owned ordinal can establish new activity. */
export function entryOrigin(ordinal: number, inherited: number | undefined) {
	if (typeof inherited === 'undefined') return;
	return ordinal < inherited ? 'inherited' : 'owned';
}

/** The tokens of one reply of the model. */
const Spent = z.looseObject({
	response_id: z.string(),
	model: z.string(),
	usage: z.looseObject({
		input_tokens: z.number(),
		cached_input_tokens: z.number(),
		cache_write_input_tokens: z.number(),
		output_tokens: z.number(),
		reasoning_output_tokens: z.number().nullish(),
	}),
});
export type Spent = z.infer<typeof Spent>;

const TurnContext = z.looseObject({ effort: z.string().nullish() });

/** The facts of one turn that no item holds. */
const Turn = z.discriminatedUnion('type', [
	z.looseObject({
		type: z.literal('task_started'),
		model_context_window: z.number().nullish(),
	}),
	z.looseObject({
		type: z.literal('task_complete'),
		time_to_first_token_ms: z.number().nullish(),
	}),
]);

/** Null for a line with other content. */
export function decodeFacts({ type, payload }: RolloutLine) {
	switch (type) {
		case 'token_usage_record':
			return { kind: 'spent' as const, ...Spent.parse(payload) };
		case 'event_msg':
			return turnFact(payload);
		default:
			return null;
	}
}

function turnFact(payload: unknown) {
	const { type } = Tagged.parse(payload);
	return listsTag(Turn, type) ? { kind: 'turn' as const, turn: Turn.parse(payload) } : null;
}

const Envelope = z.looseObject({
	type: Line.shape.type,
	timestamp: Id,
	payload: Line.shape.payload.exactOptional(),
});

interface MessageType {
	readonly type: 'message';
}
type MessageItem = Extract<Response, MessageType>;

/** Codex labels what each part of a message is. */
export function hasKind(
	{ internal_chat_message_metadata_passthrough: metadata }: MessageItem,
	kind: 'user.text' | 'skills.selected_skill_instructions',
) {
	return metadata?.content_item_kinds?.includes(kind) === true;
}

export type CodexEntry = ReturnType<typeof decode>;

export function decode(value: unknown) {
	const { type, timestamp, payload } = Envelope.parse(value);
	switch (type) {
		case 'session_meta':
			return { kind: type, payload: Meta.parse(payload) } as const;
		case 'token_usage_record':
			return { kind: type, payload: Spent.parse(payload) } as const;
		case 'turn_context':
			return { kind: type, payload: TurnContext.parse(payload) } as const;
	}

	const row = rolloutItem(type, payload);
	return typeof row === 'undefined' ? { kind: 'unknown' as const } : { ...row, timestamp };
}

/** A thread works in turns. Each one has a start and an end. */
const TurnEvent = z.discriminatedUnion('type', [
	z.looseObject({ type: z.enum(['task_started', 'task_complete']) }),
	z.looseObject({ type: z.literal('turn_aborted'), reason: Id }),
]);

export type RolloutItem = ReturnType<typeof rolloutItem>;

/** A new item is opaque. A malformed known Tool must still fail Observation. */
export function rolloutItem(type: string, payload: unknown) {
	switch (type) {
		case 'response_item': {
			const { type: tag } = Tagged.parse(payload);
			if (!listsTag(Response, tag)) return;

			return { kind: type, item: Response.parse(payload) } as const;
		}
		case 'event_msg': {
			const { type: tag } = Tagged.parse(payload);
			if (listsTag(TurnEvent, tag)) {
				return { kind: 'turn', turn: TurnEvent.parse(payload) } as const;
			}
			if (tag !== 'item_completed') return;

			const event = Completed.parse(payload);
			if (!listsTag(Operation, event.item.type)) return;

			// MCP arguments already passed JSON validation. Keep them and any extra fields by reference.
			const fields = Operation.parse(event.item);
			const item = fields.type === 'McpToolCall' ? { ...event.item, ...fields } : fields;
			return { kind: type, event, item } as const;
		}
		default:
			break;
	}
}
