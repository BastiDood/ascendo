import { z } from 'zod';

const Value = z.json();
const Tagged = z.object({ type: z.string() });
const Id = z.string().nullish();
const NativePart = Value.transform(value => ({ type: 'native' as const, value }));
const TextPart = z.looseObject({ type: z.enum(['input_text', 'output_text']), text: z.string() });
const MessageParts = z.array(z.union([TextPart, NativePart])).nullish();
const SummaryParts = z
	.array(
		z.union([
			z.looseObject({ ...TextPart.shape, type: z.literal('summary_text') }),
			NativePart,
		]),
	)
	.nullish();
const ReasoningParts = z
	.array(
		z.union([
			z.looseObject({ ...TextPart.shape, type: z.enum(['reasoning_text', 'text']) }),
			NativePart,
		]),
	)
	.nullish();

export const Meta = z.looseObject({
	id: z.string(),
	subagent_history_start_ordinal: z.int().nonnegative().exactOptional(),
	forked_from_id: Id,
	parent_thread_id: Id,
	agent_role: Id,
	agent_path: Id,
});

/** The output of a tool call: the text itself or its content items. */
const Output = z.union([
	z.string(),
	z.array(
		z.discriminatedUnion('type', [
			z.looseObject({ type: z.literal('input_text'), text: z.string() }).catchall(Value),
			z.looseObject({ type: z.enum(['input_image', 'input_audio']) }).catchall(Value),
		]),
	),
]);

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
	z.looseObject({ type: z.literal('local_shell_call'), call_id: Id, id: Id, action: Value }),
	z.looseObject({ type: z.literal('web_search_call'), action: Value.exactOptional() }),
	z.looseObject({ type: z.literal('function_call_output'), call_id: Id, output: Output }),
	z.looseObject({ type: z.literal('custom_tool_call_output'), call_id: Id, output: Output }),
	z.looseObject({ type: z.literal('message'), role: z.string(), content: MessageParts }),
	z.looseObject({ type: z.literal('reasoning'), summary: SummaryParts, content: ReasoningParts }),
]);
export type Response = z.infer<typeof Response>;
const responseTypes = new Set<string>(Response.options.map(({ shape }) => shape.type.value));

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
	z.looseObject({ ...Command, type: z.literal('unknown') }),
]);

const Operation = z.discriminatedUnion('type', [
	z.looseObject({
		type: z.literal('WebSearch'),
		id: Id,
		query: z.string(),
		action: Value,
		results: z.array(Value).exactOptional(),
	}),
	z.looseObject({
		type: z.literal('CommandExecution'),
		id: Id,
		status: z.string(),
		exit_code: z.number().nullish(),
		command: z.array(z.string()),
		parsed_cmd: z.array(z.union([ParsedCommand, NativePart])).nullish(),
		cwd: z.string(),
		aggregated_output: z.string().nullish(),
	}),

	z.object({
		type: z.literal('McpToolCall'),
		id: Id,
		status: Id,
		server: Id,
		tool: Id,
	}),
	z.looseObject({
		type: z.literal('FileChange'),
		id: Id,
		status: Id,
		changes: Value.exactOptional(),
	}),
	z.looseObject({ type: z.literal('SubAgentActivity'), id: Id, kind: Id, agent_thread_id: Id }),
	z.looseObject({
		type: z.literal('CollabAgentToolCall'),
		id: Id,
		tool: Id,
		status: Id,
		receiver_thread_ids: z.array(z.string()).nullish(),
	}),
]);
export type Operation = z.infer<typeof Operation>;
const operationTypes = new Set<string>(Operation.options.map(({ shape }) => shape.type.value));

const Completed = z.looseObject({
	item: z.object({ ...Tagged.shape, arguments: Value.exactOptional() }).catchall(Value),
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

const Envelope = z.looseObject({
	type: Line.shape.type,
	timestamp: Id,
	payload: Line.shape.payload.exactOptional(),
	item: Value.exactOptional(),
});

export type CodexEntry = ReturnType<typeof decode>;

export function decode(value: unknown) {
	try {
		const { type, timestamp, payload, item } = Envelope.parse(value);
		switch (type) {
			case 'session_meta':
				return { kind: type, payload: Meta.parse(payload), value } as const;
			case 'item.started':
			case 'item.updated':
			case 'item.completed':
				if (typeof item !== 'undefined') return { kind: type, item, value } as const;
				break;
			default: {
				const row = rolloutItem(type, payload);
				if (typeof row !== 'undefined') return { ...row, timestamp, payload, value };
			}
		}
	} catch (error) {
		if (!(error instanceof z.ZodError)) throw error;
	}
	return { kind: 'unknown' as const, value };
}

export type RolloutItem = ReturnType<typeof rolloutItem>;

/** A new item is opaque. A malformed known Tool must still fail Observation. */
export function rolloutItem(type: string, payload: unknown) {
	switch (type) {
		case 'response_item': {
			const { type: tag } = Tagged.parse(payload);
			if (!responseTypes.has(tag)) return;
			return { kind: type, item: Response.parse(payload) } as const;
		}
		case 'event_msg': {
			const { type: tag } = Tagged.parse(payload);
			if (tag !== 'item_completed') return;

			const event = Completed.parse(payload);
			if (!operationTypes.has(event.item.type)) return;

			// MCP arguments already passed JSON validation. Keep them and any extra fields by reference.
			const fields = Operation.parse(event.item);
			const item = fields.type === 'McpToolCall' ? { ...event.item, ...fields } : fields;
			return { kind: type, event, item } as const;
		}
		default:
			break;
	}
}
