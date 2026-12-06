import { isDeepStrictEqual } from 'node:util';

import type { JsonValue } from 'type-fest';
import { z } from 'zod';

import type { Rollout } from './rollouts.ts';

/** A line of a rollout. Codex adds types of lines and of payloads. Only the known ones are read. */
export interface RolloutLine {
	readonly type: string;
	readonly payload: JsonValue;
}

/** The lines of the rollout of a thread. */
export interface RolloutLog {
	readonly name: string;
	readonly lines: readonly RolloutLine[];
}

/** A line of a rollout that Codex 0.172.0 does not write. The adapter must follow a new rollout format. */
export class RolloutLineError extends Error {
	override readonly name = 'RolloutLineError';

	constructor(rollout: string, line: number, options: ErrorOptions) {
		super(`Line ${line} of the Codex rollout ${rollout} does not parse.`, options);
	}
}

const Line = z.object({ type: z.string(), payload: z.json() });

/** An item of the history of a thread, or a payload of a line. */
const Item = z.object({ type: z.string() });

/** The payload of an `item_completed` event. Its item is a step of a turn. */
const CompletedItem = z.object({ item: z.json() });

/** The output of a tool call: the text itself or its content items. */
const Output = z.union([
	z.string(),
	z.array(
		z.discriminatedUnion('type', [
			z.object({ type: z.literal('input_text'), text: z.string() }),
			z.object({ type: z.enum(['input_image', 'input_audio']) }),
		]),
	),
]);

/**
 * An item that holds a tool call or its output. A `response_item` line holds an item of the history.
 * An `item_completed` event holds a step of a turn. Code mode runs each shell command inside the
 * `exec` tool. Only the `CommandExecution` step of that command records the command, its working
 * directory, and its full output.
 */
const ToolItem = z.discriminatedUnion('type', [
	z.object({ type: z.literal('function_call'), name: z.string(), arguments: z.string() }),
	z.object({ type: z.literal('custom_tool_call'), name: z.string(), input: z.string() }),
	z.object({ type: z.literal('local_shell_call'), action: z.json() }),
	z.object({ type: z.literal('function_call_output'), output: Output }),
	z.object({ type: z.literal('custom_tool_call_output'), output: Output }),
	z.object({
		type: z.literal('CommandExecution'),
		command: z.array(z.string()),
		cwd: z.string(),
		aggregated_output: z.string().nullable(),
	}),
]);

/** The reads of the session from its rollouts and from the rollout of the `restored` recording. */
export function sessionReads(rollouts: readonly Rollout[], restored?: Rollout) {
	const logs = rollouts.map(rollout => ({ name: rollout.name, lines: linesOf(rollout) }));
	return typeof restored === 'undefined'
		? rolloutReads(logs)
		: rolloutReads(logs, linesOf(restored));
}

/** Each line of a rollout. Codex ends each line with `\n`. */
function linesOf({ name, text }: Rollout) {
	return text
		.split('\n')
		.slice(0, -1)
		.map((line, index) => {
			try {
				return Line.parse(JSON.parse(line));
			} catch (error) {
				throw error instanceof SyntaxError || error instanceof z.ZodError
					? new RolloutLineError(name, index + 1, { cause: error })
					: error;
			}
		});
}

/** The reads of a line that holds no tool call and no output. */
const NO_READS = { calls: [], outputs: [] };

/**
 * The tool calls and the outputs that the rollouts of the session hold for every thread. A rollout
 * that starts with the `restored` recording continues it. Its calls skip the recording. A subagent
 * that forks the thread repeats the calls of the recording with other timestamps. Those calls count
 * again.
 */
export function rolloutReads(logs: readonly RolloutLog[], restored?: readonly RolloutLine[]) {
	const reads = logs.flatMap(({ name, lines }) => {
		const continues =
			typeof restored !== 'undefined' &&
			restored.length <= lines.length &&
			restored.every((line, index) => isDeepStrictEqual(lines[index], line));
		return lines
			.entries()
			.drop(continues ? restored.length : 0)
			.map(([index, line]) => lineReads(name, index + 1, line))
			.toArray();
	});
	return {
		calls: reads.flatMap(({ calls }) => calls),
		outputs: reads.flatMap(({ outputs }) => outputs),
		opaque: false,
	};
}

/** The tool calls and the outputs that the line `number` of the rollout `name` holds. */
function lineReads(name: string, number: number, { type, payload }: RolloutLine) {
	try {
		return payloadReads(type, payload);
	} catch (error) {
		throw error instanceof z.ZodError
			? new RolloutLineError(name, number, { cause: error })
			: error;
	}
}

/** The tool calls and the outputs that the payload of a line holds. */
function payloadReads(type: string, payload: JsonValue) {
	switch (type) {
		case 'response_item':
			return itemReads(payload);
		case 'event_msg': {
			const { type: event } = Item.parse(payload);
			if (event !== 'item_completed') return NO_READS;
			const { item } = CompletedItem.parse(payload);
			return itemReads(item);
		}
		default:
			return NO_READS;
	}
}

/** The tool calls and the outputs that an item holds. An item of an unknown type holds none. */
function itemReads(item: JsonValue) {
	const { type } = Item.parse(item);
	const known = ToolItem.options.some(({ shape }) => shape.type.value === type);
	return known ? toolReads(ToolItem.parse(item)) : NO_READS;
}

function toolReads(item: z.infer<typeof ToolItem>) {
	switch (item.type) {
		case 'function_call':
			return { calls: [`${item.name} ${item.arguments}`], outputs: [] };
		case 'custom_tool_call':
			return { calls: [`${item.name} ${item.input}`], outputs: [] };
		case 'local_shell_call':
			return { calls: [`local_shell_call ${JSON.stringify(item.action)}`], outputs: [] };
		case 'function_call_output':
		case 'custom_tool_call_output': {
			const { output } = item;
			const text =
				typeof output === 'string'
					? output
					: output
							.map(content => (content.type === 'input_text' ? content.text : ''))
							.join('');
			return { calls: [], outputs: [text] };
		}
		case 'CommandExecution': {
			const { command, cwd, aggregated_output: output } = item;
			return {
				calls: [`CommandExecution ${JSON.stringify({ command, cwd })}`],
				outputs: output === null ? [] : [output],
			};
		}
	}
}
