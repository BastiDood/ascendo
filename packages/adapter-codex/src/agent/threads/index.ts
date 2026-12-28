import { addUsage } from '@ascendo/adapter/evidence';
import { readLines } from '@ascendo/adapter/lines';
import type { TokenUsage } from '@ascendo/core';
import type { History, Invoked } from '@ascendo/core/harness';
import type { Except, Writable } from 'type-fest';
import { z } from 'zod';

import type { Rollout } from '#agent/rollouts.ts';
import {
	decodeFacts,
	Line,
	Meta,
	hasKind,
	rolloutItem,
	type RolloutLine,
	type Operation,
	type Response,
} from '#entries.ts';
import { tokensOf } from '#tokens.ts';

import { indexSkills, SkillRuns, type SkillPlaces } from './invoked.ts';

export type { RolloutLine };

/** The history boundary and the entries after the header at their original ordinals. */
export interface RolloutLog {
	readonly name: string;
	readonly boundary: Pick<History, 'id' | 'inherited'>;
	readonly entries:
		| AsyncIterable<readonly [ordinal: number, entry: RolloutLine]>
		| Iterable<readonly [ordinal: number, entry: RolloutLine]>;
}

/** A line of a rollout that Codex does not write. The adapter must follow a new rollout format. */
export class RolloutLineError extends Error {
	override readonly name = 'RolloutLineError';
	readonly rollout: string;
	readonly line: number;

	constructor(rollout: string, line: number, options: ErrorOptions) {
		super(`Line ${line} of the Codex rollout \`${rollout}\` does not parse.`, options);
		this.rollout = rollout;
		this.line = line;
	}
}

/** What the owned lines of a rollout tell besides its skills. */
interface RolloutFacts {
	readonly usage: Map<string, TokenUsage>;
	readonly firstTokenMs?: number;
	readonly contextWindow?: number;
}

interface FinishedSession {
	readonly rollouts: readonly Rollout[];
	/** The rollout that the session continued. */
	readonly restored: Rollout | undefined;
	/** Absent when the turn never started a thread. */
	readonly main: string | undefined;
	readonly places: SkillPlaces;
}

/** What the threads of the session ran and spent. */
export async function readThreads({ rollouts, restored, main, places }: FinishedSession) {
	const index = indexSkills(places);
	const histories: History[] = [];
	const invoked: Invoked[] = [];
	let timing: Except<RolloutFacts, 'usage'> = {};
	// The SDK reports only the tokens of the main thread.
	const delegated = new Map<string, TokenUsage>();
	for (const rollout of rollouts) {
		// oxlint-disable-next-line no-await-in-loop -- one thread at a time keeps the order of the runs
		const log = await openRollout(rollout, main, restored);
		const { id } = log.boundary;
		const skills = new SkillRuns(index, id);
		// oxlint-disable-next-line no-await-in-loop -- as above
		const { usage, ...own } = await readRollout(skills, log);
		histories.push({ ...log.boundary, file: rollout.file });
		for (const skill of skills.values()) invoked.push(skill);

		if (id === main) {
			timing = own;
			continue;
		}
		for (const [model, tokens] of usage) addUsage(delegated, model, tokens);
	}

	return { histories, invoked, timing, delegated };
}

async function openRollout({ name, file }: Rollout, main: string | undefined, restored?: Rollout) {
	const recorded =
		restored?.name === name
			? await countInherited(readLines(file), readLines(restored.file))
			: 0;
	const boundary = historyBoundary(await headerOf(name, file), recorded, main);

	// The first line is the header even in a fresh rollout.
	const entries = parsedLines(name, readLines(file), Math.max(recorded, 1));
	return { name, boundary, entries } satisfies RolloutLog;
}

/** Codex appends to the copy of the earlier rollout. Count its lines before the new turn. */
export async function countInherited(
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

/** A thread ran only what comes after its inherited prefix. */
export async function readRollout(
	skills: SkillRuns,
	{ name, boundary: { inherited }, entries }: RolloutLog,
) {
	const facts: Writable<RolloutFacts> = { usage: new Map<string, TokenUsage>() };

	// No line of a rollout with an unknown boundary can establish new activity.
	if (typeof inherited === 'undefined') return facts;

	for await (const [ordinal, line] of entries) {
		if (ordinal < inherited) continue;

		recordFacts(facts, line);
		const item = itemOf(name, ordinal + 1, line);
		if (typeof item !== 'undefined') recordSkills(skills, item);
	}
	return facts;
}

function recordSkills(
	skills: Pick<SkillRuns, 'addCommand' | 'addInjected'>,
	item: Operation | Response,
) {
	switch (item.type) {
		case 'CommandExecution':
			skills.addCommand(item);
			return;
		case 'message':
			if (!hasKind(item, 'skills.selected_skill_instructions')) return;
			if (!Array.isArray(item.content)) return;
			for (const part of item.content) {
				if (part.type === 'input_text') skills.addInjected(part.text);
			}
			break;
		case 'AgentMessage':
		case 'ImageView':
		case 'Reasoning':
		case 'agent_message':
		case 'reasoning':
		case 'function_call':
		case 'function_call_output':
		case 'custom_tool_call':
		case 'custom_tool_call_output':
		case 'local_shell_call':
		case 'web_search_call':
		case 'WebSearch':
		case 'McpToolCall':
		case 'FileChange':
		case 'ContextCompaction':
		case 'SubAgentActivity':
	}
}

function recordFacts(facts: Writable<RolloutFacts>, line: RolloutLine) {
	const fact = decodeFacts(line);
	if (fact === null) return;
	if (fact.kind === 'spent') {
		addUsage(facts.usage, fact.model, tokensOf(fact.usage));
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

/** The item on the line `number` of the rollout `name`. */
function itemOf(name: string, number: number, { type, payload }: RolloutLine) {
	try {
		const row = rolloutItem(type, payload);
		return row?.item;
	} catch (error) {
		throw error instanceof z.ZodError
			? new RolloutLineError(name, number, { cause: error })
			: error;
	}
}
