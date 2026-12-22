import { linesOf } from '@ascendo/adapter/lines';
import type { History } from '@ascendo/core/harness';
import type { JsonValue } from 'type-fest';
import { z } from 'zod';

import {
	Line,
	Meta,
	entryOrigin,
	rolloutItem,
	type RolloutItem,
	type RolloutLine,
	type Response,
	type Operation,
} from '#entries.ts';

import type { SkillCommand } from './invoked.ts';
import type { Rollout } from './rollouts.ts';

export type { RolloutLine } from '#entries.ts';

/** The history boundary and the remaining entries at their original ordinals. */
export interface RolloutLog {
	readonly name: string;
	readonly boundary: Pick<History, 'id' | 'inherited'>;
	readonly entries: Iterable<readonly [ordinal: number, entry: RolloutLine]>;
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
		super(`Line ${line} of the Codex rollout \`${rollout}\` does not parse.`, options);
	}
}

/** The reads of the session from its rollouts and from the rollout of the `restored` recording. */
export function sessionReads(
	rollouts: readonly Rollout[],
	main: string | undefined,
	restored?: Rollout,
) {
	const histories: History[] = [];
	const children = new Map<string, SkillCommand[]>();
	const calls: RolloutCall[] = [];
	const outputs: string[] = [];
	let opaque = false;
	for (const rollout of rollouts) {
		const log = openRollout(rollout, main, restored);
		const { commands, reads } = rolloutReads(log, main);
		const { id } = log.boundary;
		histories.push({ ...log.boundary, text: rollout.text });
		if (typeof main === 'string' && id !== main) children.set(id, commands);
		calls.push(...reads.calls);
		outputs.push(...reads.outputs);
		opaque ||= reads.opaque;
	}

	return { histories, children, observed: { ...readsOf(calls, outputs), opaque } };
}

function openRollout(rollout: Rollout, main: string | undefined, restored?: Rollout) {
	const { name, text } = rollout;
	const prefix = recordedPrefix(rollout, restored);
	const end = text.indexOf('\n');
	if (end === -1) throw new TypeError('A Codex rollout has no session metadata.');

	const header = parseLine(name, 1, text.slice(0, end));
	const boundary = historyBoundary(header, prefix.count, main);

	// Skip the header even in a fresh rollout. A fork still contributes inherited reads.
	const { count, offset } = prefix.count === 0 ? { count: 1, offset: end + 1 } : prefix;
	const entries = parsedLines(name, text.slice(offset), count);
	return { name, boundary, entries } satisfies RolloutLog;
}

/** Codex appends to the restored file. Count only complete lines before the new turn. */
export function recordedPrefix(rollout: Rollout, restored?: Rollout) {
	if (rollout.name !== restored?.name) return { count: 0, offset: 0 };
	if (!rollout.text.startsWith(restored.text)) {
		throw new TypeError('The resumed Codex rollout lost its recorded prefix.');
	}

	let count = 0;
	let offset = 0;
	for (const { end } of linesOf(restored.text)) {
		if (end === restored.text.length) break;
		++count;
		offset = end + 1;
	}
	return { count, offset };
}

/** Ordinal zero is session_meta. The first owned item follows the inherited prefix. */
export function historyBoundary(first: RolloutLine, recorded: number, main?: string) {
	if (first.type !== 'session_meta') {
		throw new TypeError('A Codex rollout has no session metadata.');
	}

	const meta = Meta.parse(first.payload);
	if (meta.id === main) return { id: main, inherited: recorded };

	const ordinal = meta.subagent_history_start_ordinal;
	return typeof ordinal === 'undefined' && typeof meta.forked_from_id === 'string'
		? { id: meta.id }
		: { id: meta.id, inherited: ordinal ?? 0 };
}

/** Each line of a rollout, parsed as the reader walks it. Codex ends each line with `\n`. */
function* parsedLines(name: string, text: string, firstOrdinal: number) {
	let ordinal = firstOrdinal;
	for (const { line, end } of linesOf(text)) {
		// The text after the last `\n` is no line.
		if (end === text.length) return;

		yield [ordinal, parseLine(name, ordinal + 1, line)] as const;
		++ordinal;
	}
}

function parseLine(name: string, number: number, line: string) {
	try {
		return Line.parse(JSON.parse(line));
	} catch (error) {
		throw error instanceof SyntaxError || error instanceof z.ZodError
			? new RolloutLineError(name, number, { cause: error })
			: error;
	}
}

/** Observation counts inherited child reads conservatively. Only owned commands can invoke a skill. */
export function rolloutReads(
	{ name, boundary: { id, inherited }, entries }: RolloutLog,
	main: string | undefined,
) {
	const calls: RolloutCall[] = [];
	const outputs: string[] = [];
	const commands: SkillCommand[] = [];
	let opaque = false;
	for (const [ordinal, line] of entries) {
		const result = lineReads(name, ordinal + 1, line);
		calls.push(...result.calls);
		outputs.push(...result.outputs);
		opaque ||= 'opaque' in result;

		if (id === main || entryOrigin(ordinal, inherited) !== 'owned' || !('command' in result)) {
			continue;
		}

		const { command, aggregated_output: output, status, exit_code } = result.command;
		if (typeof output !== 'string') continue;
		commands.push({
			command: command.join(' '),
			aggregated_output: output,
			status,
			exit_code,
		});
	}

	return { commands, reads: { calls, outputs, opaque } };
}

/** The tool calls and the outputs that the line `number` of the rollout `name` holds. */
function lineReads(name: string, number: number, { type, payload }: RolloutLine) {
	let row: RolloutItem;
	try {
		row = rolloutItem(type, payload);
	} catch (error) {
		throw error instanceof z.ZodError
			? new RolloutLineError(name, number, { cause: error })
			: error;
	}

	return typeof row === 'undefined' ? NO_READS : toolReads(row.item);
}

function toolReads(item: Operation | Response) {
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
			// An unknown block can name any path.
			return typeof output !== 'string' && output.some(({ type }) => type === 'unknown')
				? { calls: [], outputs: [text], opaque: true }
				: { calls: [], outputs: [text] };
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
				outputs: typeof output === 'string' ? [output] : [],
				command: item,
			};
		}
		case 'message':
		case 'reasoning':
		case 'FileChange':
		case 'McpToolCall':
		case 'CollabAgentToolCall':
		case 'SubAgentActivity':
			return NO_READS;
	}
}

function readsOf(calls: RolloutCall[], outputs: string[]) {
	return {
		calls: calls.map(call =>
			call.type === 'text'
				? `${call.name} ${call.text}`
				: `${call.name} ${JSON.stringify(call.value)}`,
		),
		outputs,
	};
}

/** The reads of a line that holds no tool call and no output. */
const NO_READS = { calls: [], outputs: [] };
