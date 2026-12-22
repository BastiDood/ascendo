import type { JsonObject } from 'type-fest';
import { describe, expect, test } from 'vitest';

import {
	countRecorded,
	historyBoundary,
	RolloutLineError,
	rolloutReads,
	type RolloutLine,
	type RolloutLog,
} from './observed.ts';

const SPAWN = 'read the triage skill';
const SCRIPT = { command: ['sh', '-c', 'cat SKILL.md'], cwd: 'file:///w' };
const SILENT = { command: ['true'], cwd: 'file:///w' };
const LISTING = { type: 'exec', command: ['ls'] };

/** A main thread that spawned a subagent. The subagent ran a shell command in code mode. */
const MAIN = log({ id: 'main', inherited: 0 }, [
	item({
		type: 'function_call',
		name: 'spawn_agent',
		arguments: SPAWN,
		call_id: 'a',
	}),
	completed('main', { type: 'SubAgentActivity', agent_thread_id: 'child' }),
	item({ type: 'function_call_output', call_id: 'a', output: 'spawned' }),
]);
const CHILD = log({ id: 'child', inherited: 0 }, [
	item({ type: 'custom_tool_call', name: 'exec', input: 'text(1)', call_id: 'b' }),
	completed('child', {
		type: 'CommandExecution',
		status: 'completed',
		exit_code: 0,
		...SCRIPT,
		aggregated_output: '---\n',
	}),
	completed('child', {
		type: 'CommandExecution',
		status: 'completed',
		exit_code: 0,
		...SILENT,
		aggregated_output: null,
	}),
	item({
		type: 'custom_tool_call_output',
		call_id: 'b',
		output: [
			{ type: 'input_text', text: 'Script ' },
			{ type: 'input_image' },
			{ type: 'input_text', text: 'completed' },
		],
	}),
	item({ type: 'local_shell_call', action: LISTING, call_id: 'c' }),
]);

describe(rolloutReads, () => {
	test('includes web actions of subagents in the observation', async () => {
		expect.assertions(1);

		const action = { type: 'search', queries: ['one', 'two'] };
		const child = log({ id: 'child', inherited: 0 }, [
			item({ type: 'web_search_call', action }),
			completed('child', { type: 'WebSearch', query: 'one', action }),
		]);
		const { reads } = await rolloutReads(child, 'main');
		expect(reads).toStrictEqual({
			calls: [
				{ type: 'value', name: 'web_search', value: action },
				{ type: 'value', name: 'web_search', value: { query: 'one', action } },
			],
			outputs: [],
			opaque: false,
		});
	});

	test('reads the calls and the outputs of every thread, the subagent included', async () => {
		expect.assertions(1);

		const {
			reads: { calls: mainCalls, outputs: mainOutputs },
		} = await rolloutReads(MAIN, 'main');
		const {
			reads: { calls: childCalls, outputs: childOutputs },
		} = await rolloutReads(CHILD, 'main');
		expect({
			calls: [...mainCalls, ...childCalls],
			outputs: [...mainOutputs, ...childOutputs],
		}).toStrictEqual({
			calls: [
				{ type: 'text', name: 'spawn_agent', text: SPAWN },
				{ type: 'text', name: 'exec', text: 'text(1)' },
				{ type: 'value', name: 'CommandExecution', value: SCRIPT },
				{ type: 'value', name: 'CommandExecution', value: SILENT },
				{ type: 'value', name: 'local_shell_call', value: LISTING },
			],
			outputs: ['spawned', '---\n', 'Script completed'],
		});
	});

	test('checks the restored file before skipping its complete lines', async () => {
		expect.assertions(3);

		const recorded = ['first', 'second'];

		await expect(
			countRecorded(linesOf(['first', 'second', 'third']), linesOf(recorded)),
		).resolves.toBe(2);
		await expect(countRecorded(linesOf(['first', 'other']), linesOf(recorded))).rejects.toThrow(
			'lost its recorded prefix',
		);
		await expect(countRecorded(linesOf(['first']), linesOf(recorded))).rejects.toThrow(
			'lost its recorded prefix',
		);
	});

	test('observes inherited child commands without counting them as skill runs', async () => {
		expect.assertions(2);
		const fork = log({ id: 'fork', inherited: 2 }, [
			completed('fork', {
				type: 'CommandExecution',
				status: 'completed',
				exit_code: 0,
				...SCRIPT,
				aggregated_output: 'old',
			}),
			completed('fork', {
				type: 'CommandExecution',
				status: 'completed',
				exit_code: 0,
				...SCRIPT,
				aggregated_output: 'new',
			}),
		]);
		const { reads, commands } = await rolloutReads(fork, 'main');
		expect(reads.outputs).toStrictEqual(['old', 'new']);
		expect(commands).toMatchObject([{ aggregated_output: 'new' }]);
	});

	test.for([
		['lacks a type', item({ name: 'exec_command' })],
		['lacks the arguments of a call', item({ type: 'function_call', name: 'exec_command' })],
		[
			'lacks the command that code mode ran',
			completed('a', { type: 'CommandExecution', cwd: '/w', aggregated_output: null }),
		],
	] as const)('names the rollout and the line of a tool item that %s', async ([, line]) => {
		expect.assertions(2);

		const invalid = log({ id: 'a', inherited: 0 }, [line]);
		await expect(rolloutReads(invalid, 'a')).rejects.toThrow(RolloutLineError);
		await expect(rolloutReads(invalid, 'a')).rejects.toThrow(
			'Line 2 of the Codex rollout `rollout-2026-01-01T00-00-00-a.jsonl` does not parse.',
		);
	});

	test('skips the lines and the items of unknown types', async () => {
		expect.assertions(1);

		const unknown = log({ id: 'a', inherited: 0 }, [
			{ type: 'later_line', payload: [1] },
			item({ type: 'later_call', arguments: 'cat x' }),
		]);
		const { reads } = await rolloutReads(unknown, 'a');
		expect(reads).toStrictEqual({
			calls: [],
			outputs: [],
			opaque: false,
		});
	});

	test('an unknown block of an output leaves the reads of the session unknown', async () => {
		expect.assertions(1);

		const output = [
			{ type: 'input_text', text: 'seen' },
			{ type: 'later_block', data: 'hidden' },
		];
		const { reads } = await rolloutReads(
			log({ id: 'a', inherited: 0 }, [
				item({ type: 'function_call_output', call_id: 'c', output }),
			]),
			'a',
		);
		expect(reads).toStrictEqual({ calls: [], outputs: ['seen'], opaque: true });
	});
});

/** The body starts at ordinal one after the metadata. */
function log(boundary: RolloutLog['boundary'], lines: readonly RolloutLine[]) {
	return {
		name: `rollout-2026-01-01T00-00-00-${boundary.id}.jsonl`,
		boundary,
		entries: lines
			.values()
			.map((line, index) => [index + 1, line] as const)
			.toArray(),
	};
}

/** The event of a step of a turn of `thread` that completed. */
function completed(thread: string, step: JsonObject) {
	return {
		type: 'event_msg',
		payload: { type: 'item_completed', thread_id: thread, item: step },
	} satisfies RolloutLine;
}

test('separates a restored prefix from the ordinal of a fork', () => {
	expect.assertions(3);
	const main = { type: 'session_meta', payload: { id: 'root' } };
	const child = {
		type: 'session_meta',
		payload: { id: 'child', forked_from_id: 'root', subagent_history_start_ordinal: 2 },
	};
	expect(historyBoundary(main, 1, 'root')).toStrictEqual({
		id: 'root',
		inherited: 1,
	});
	expect(historyBoundary(child, 1, 'root')).toStrictEqual({
		id: 'child',
		inherited: 2,
	});
	const fork = { type: 'session_meta', payload: { id: 'child', forked_from_id: 'root' } };
	expect(historyBoundary(fork, 1, 'root')).toStrictEqual({ id: 'child' });
});

function item(payload: JsonObject) {
	return { type: 'response_item', payload } satisfies RolloutLine;
}

async function* linesOf(lines: readonly string[]) {
	yield* await Promise.resolve(lines);
}
