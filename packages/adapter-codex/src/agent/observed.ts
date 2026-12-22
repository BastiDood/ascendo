import { addUsage } from '@ascendo/adapter/evidence';
import { readLines } from '@ascendo/adapter/lines';
import { settleAll } from '@ascendo/adapter/settle';
import type { TokenUsage } from '@ascendo/core';
import type { History } from '@ascendo/core/harness';
import type { Except, Writable } from 'type-fest';
import { z } from 'zod';

import {
	decodeFacts,
	Line,
	Meta,
	entryOrigin,
	rolloutItem,
	type RolloutItem,
	type RolloutLine,
	type Response,
	type Operation,
} from '#entries.ts';
import { tokensOf } from '#tokens.ts';

import type { SkillCommand } from './invoked.ts';
import type { Rollout } from './rollouts.ts';

export type { RolloutLine } from '#entries.ts';

/** The history boundary and the remaining entries at their original ordinals. */
export interface RolloutLog {
	readonly name: string;
	readonly boundary: Pick<History, 'id' | 'inherited'>;
	readonly entries:
		| AsyncIterable<readonly [ordinal: number, entry: RolloutLine]>
		| Iterable<readonly [ordinal: number, entry: RolloutLine]>;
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
	readonly value: unknown;
}

export type RolloutCall = TextCall | ValueCall;

/** A line of a rollout that Codex does not write. The adapter must follow a new rollout format. */
export class RolloutLineError extends Error {
	override readonly name = 'RolloutLineError';

	constructor(rollout: string, line: number, options: ErrorOptions) {
		super(`Line ${line} of the Codex rollout \`${rollout}\` does not parse.`, options);
	}
}

/** What the owned lines of a rollout tell besides its reads. */
interface RolloutFacts {
	readonly usage: Readonly<Record<string, TokenUsage>>;
	readonly firstTokenMs?: number;
	readonly contextWindow?: number;
}

/** The reads of the session from its rollouts and from the rollout of the `restored` recording. */
export async function sessionReads(
	rollouts: readonly Rollout[],
	main: string | undefined,
	restored?: Rollout,
) {
	const found = await settleAll(
		rollouts.map(async rollout => {
			const log = await openRollout(rollout, main, restored);
			const { commands, reads, facts } = await rolloutReads(log, main);
			const { file } = rollout;
			return { file, log, commands, reads, facts };
		}),
	);

	const histories: History[] = [];
	const children = new Map<string, SkillCommand[]>();
	const calls: RolloutCall[] = [];
	const outputs: string[] = [];
	let opaque = false;
	let timing: Except<RolloutFacts, 'usage'> = {};
	// The SDK reports only the tokens of the main thread.
	let delegated: RolloutFacts['usage'] = {};
	for (const {
		file,
		log,
		commands,
		reads,
		facts: { usage, ...own },
	} of found) {
		const { id } = log.boundary;
		histories.push({ ...log.boundary, file });
		if (typeof main === 'string' && id !== main) children.set(id, commands);
		calls.push(...reads.calls);
		outputs.push(...reads.outputs);
		opaque ||= reads.opaque;
		if (id === main) {
			timing = own;
		} else {
			for (const [model, tokens] of Object.entries(usage)) {
				delegated = addUsage(delegated, model, tokens);
			}
		}
	}

	return {
		histories,
		children,
		observed: { ...readsOf(calls, outputs), opaque },
		timing,
		delegated,
	};
}

async function openRollout({ name, file }: Rollout, main: string | undefined, restored?: Rollout) {
	const recorded =
		restored?.name === name
			? await countRecorded(readLines(file), readLines(restored.file))
			: 0;
	const boundary = historyBoundary(await headerOf(name, file), recorded, main);

	// Skip the header even in a fresh rollout. A fork still contributes inherited reads.
	const entries = parsedLines(name, readLines(file), Math.max(recorded, 1));
	return { name, boundary, entries } satisfies RolloutLog;
}

/** Codex appends to the copy of the recorded file. Count its lines before the new turn. */
export async function countRecorded(
	lines: AsyncGenerator<string>,
	recorded: AsyncIterable<string>,
) {
	await using own = lines;
	let count = 0;
	for await (const line of recorded) {
		// oxlint-disable-next-line no-await-in-loop -- both files advance together
		const next = await own.next();
		if (next.done === true || next.value !== line) {
			throw new TypeError('The resumed Codex rollout lost its recorded prefix.');
		}
		++count;
	}
	return count;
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

async function headerOf(name: string, file: string) {
	// The generator holds the file open until its disposal.
	await using lines = readLines(file);
	const first = await lines.next();
	if (first.done === true) {
		throw new TypeError('A Codex rollout has no session metadata.');
	}
	return parseLine(name, 1, first.value);
}

/** Each line from the ordinal `first` on, parsed as the reader walks it. */
async function* parsedLines(name: string, lines: AsyncIterable<string>, first: number) {
	let ordinal = 0;
	for await (const line of lines) {
		if (ordinal >= first) yield [ordinal, parseLine(name, ordinal + 1, line)] as const;
		++ordinal;
	}
}

function parseLine(name: string, number: number, line: string) {
	try {
		const value: unknown = JSON.parse(line);
		return Line.parse(value);
	} catch (error) {
		throw error instanceof SyntaxError || error instanceof z.ZodError
			? new RolloutLineError(name, number, { cause: error })
			: error;
	}
}

/** Observation counts inherited child reads conservatively. Only owned commands can invoke a skill. */
export async function rolloutReads(
	{ name, boundary: { id, inherited }, entries }: RolloutLog,
	main: string | undefined,
) {
	const calls: RolloutCall[] = [];
	const outputs: string[] = [];
	const commands: SkillCommand[] = [];
	const facts: Writable<RolloutFacts> = { usage: {} };
	let opaque = false;
	for await (const [ordinal, line] of entries) {
		if (entryOrigin(ordinal, inherited) === 'owned') recordFacts(facts, line);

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

	return { commands, reads: { calls, outputs, opaque }, facts };
}

function recordFacts(facts: Writable<RolloutFacts>, line: RolloutLine) {
	const fact = decodeFacts(line);
	if (fact === null) return;
	if (fact.kind === 'spent') {
		facts.usage = addUsage(facts.usage, fact.model, tokensOf(fact.usage));
		return;
	}

	const { turn } = fact;
	switch (turn.type) {
		case 'task_started':
			if (typeof turn.model_context_window === 'number') {
				facts.contextWindow ??= turn.model_context_window;
			}
			break;
		case 'task_complete':
			if (typeof turn.time_to_first_token_ms === 'number') {
				facts.firstTokenMs ??= turn.time_to_first_token_ms;
			}
			break;
	}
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
		// The rollout of the other thread holds its reads.
		case 'agent_message':
		case 'message':
		case 'reasoning':
		case 'FileChange':
		case 'McpToolCall':
		case 'ContextCompaction':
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
