import { isDeepStrictEqual } from 'node:util';

import { linesOf } from '@ascendo/core/adapter';
import type { JsonValue } from 'type-fest';
import { z } from 'zod';

import type { Rollout } from './rollouts.ts';

/** A line of a rollout. Codex adds types of lines and of payloads. Only the known ones are read. */
export interface RolloutLine {
	readonly type: string;
	readonly payload: unknown;
}

/** The lines of the rollout of a thread. */
export interface RolloutLog {
	readonly name: string;
	readonly lines: Iterable<RolloutLine>;
}

/** A tool call whose input is text, such as the arguments of a function call. */
interface TextCall {
	readonly type: 'text';
	readonly name: string;
	readonly text: string;
}

/** A tool call whose input is a JSON value, such as the action of a shell call. */
interface ValueCall {
	readonly type: 'value';
	readonly name: string;
	readonly value: JsonValue;
}

export type RolloutCall = TextCall | ValueCall;

/** A line of a rollout that Codex does not write. The adapter must follow a new rollout format. */
export class RolloutLineError extends Error {
	override readonly name = 'RolloutLineError';

	constructor(rollout: string, line: number, options: ErrorOptions) {
		super(`Line ${line} of the Codex rollout ${rollout} does not parse.`, options);
	}
}

/** A line of a rollout. Only the payload of a known type is read. Its parse validates only what it reads. */
const Line = z.object({ type: z.string(), payload: z.unknown() });

/** An item of the history of a thread, or a payload of a line. */
const Item = z.object({ type: z.string() });

/** The payload of an `item_completed` event. Its item is a step of a turn. */
const CompletedItem = z.object({ item: z.unknown() });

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
	z.object({ type: z.literal('web_search_call'), action: z.json().exactOptional() }),
	z.object({
		type: z.literal('WebSearch'),
		query: z.string(),
		action: z.json(),
		results: z.array(z.json()).exactOptional(),
	}),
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
	const logs = rollouts
		.values()
		.map(rollout => ({ name: rollout.name, lines: parsedLines(rollout) }));
	const recording = typeof restored === 'undefined' ? [] : [...parsedLines(restored)];
	const { calls, outputs } = rolloutReads(logs, recording);
	return {
		calls: calls.map(call =>
			call.type === 'text'
				? `${call.name} ${call.text}`
				: `${call.name} ${JSON.stringify(call.value)}`,
		),
		outputs,
		opaque: false,
	};
}

/** Each line of a rollout, parsed as the reader walks it. Codex ends each line with `\n`. */
function* parsedLines({ name, text }: Rollout) {
	let number = 0;
	for (const { line, end } of linesOf(text)) {
		// The text after the last `\n` is no line.
		if (end === text.length) return;
		++number;
		try {
			yield Line.parse(JSON.parse(line));
		} catch (error) {
			throw error instanceof SyntaxError || error instanceof z.ZodError
				? new RolloutLineError(name, number, { cause: error })
				: error;
		}
	}
}

/** The reads of a line that holds no tool call and no output. */
const NO_READS = { calls: [], outputs: [] };

/**
 * The tool calls and the outputs that the rollouts of the session hold for every thread. A rollout
 * that starts with every line of the `restored` recording continues it. Its calls skip the recording.
 * A subagent that forks the thread repeats the calls of the recording with other timestamps. Those
 * calls count again.
 */
export function rolloutReads(logs: Iterable<RolloutLog>, restored: readonly RolloutLine[]) {
	const calls: RolloutCall[] = [];
	const outputs: string[] = [];
	for (const { name, lines } of logs) {
		for (const [number, line] of countedLines(lines, restored)) {
			const { calls: own, outputs: printed } = lineReads(name, number, line);
			calls.push(...own);
			outputs.push(...printed);
		}
	}
	return { calls, outputs };
}

/** Each line of a rollout that counts with its number. A rollout that holds every line of the recording skips them. */
function* countedLines(lines: Iterable<RolloutLine>, restored: readonly RolloutLine[]) {
	// The lines that match the recording so far. They count unless the rollout holds all of it.
	const pending: RolloutLine[] = [];
	let prefix = true;
	let number = 0;
	for (const line of lines) {
		++number;
		if (prefix && number <= restored.length && isDeepStrictEqual(line, restored[number - 1])) {
			pending.push(line);
			continue;
		}
		if (prefix && pending.length < restored.length) {
			yield* pending.entries().map(([index, earlier]) => [index + 1, earlier] as const);
		}
		prefix = false;
		yield [number, line] as const;
	}
	if (prefix && pending.length < restored.length) {
		yield* pending.entries().map(([index, earlier]) => [index + 1, earlier] as const);
	}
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
function payloadReads(type: string, payload: unknown) {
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
function itemReads(item: unknown) {
	const { type } = Item.parse(item);
	const known = ToolItem.options.some(({ shape }) => shape.type.value === type);
	return known ? toolReads(ToolItem.parse(item)) : NO_READS;
}

function toolReads(item: z.infer<typeof ToolItem>) {
	switch (item.type) {
		case 'function_call':
			return {
				calls: [{ type: 'text', name: item.name, text: item.arguments } satisfies TextCall],
				outputs: [],
			};
		case 'custom_tool_call':
			return {
				calls: [{ type: 'text', name: item.name, text: item.input } satisfies TextCall],
				outputs: [],
			};
		case 'web_search_call':
			return typeof item.action === 'undefined'
				? NO_READS
				: {
						calls: [
							{
								type: 'value',
								name: 'web_search',
								value: item.action,
							} satisfies ValueCall,
						],
						outputs: [],
					};
		case 'WebSearch': {
			const { query, action, results } = item;
			return {
				calls: [
					{
						type: 'value',
						name: 'web_search',
						value: { query, action },
					} satisfies ValueCall,
				],
				outputs: results?.map(result => JSON.stringify(result)) ?? [],
			};
		}
		case 'local_shell_call':
			return {
				calls: [
					{
						type: 'value',
						name: 'local_shell_call',
						value: item.action,
					} satisfies ValueCall,
				],
				outputs: [],
			};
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
				calls: [
					{
						type: 'value',
						name: 'CommandExecution',
						value: { command, cwd },
					} satisfies ValueCall,
				],
				outputs: output === null ? [] : [output],
			};
		}
	}
}
