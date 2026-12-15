import type { JsonObject } from 'type-fest';
import { describe, expect, test } from 'vitest';

import { RolloutLineError, rolloutReads, type RolloutLine } from './observed.ts';

const SPAWN = 'read the triage skill';
const SCRIPT = { command: ['sh', '-c', 'cat SKILL.md'], cwd: 'file:///w' };
const SILENT = { command: ['true'], cwd: 'file:///w' };
const LISTING = { type: 'exec', command: ['ls'] };

/** A main thread that spawned a subagent. The subagent ran a shell command in code mode. */
const MAIN = log('main', [
	item({
		type: 'function_call',
		name: 'spawn_agent',
		arguments: SPAWN,
		call_id: 'a',
	}),
	completed('main', { type: 'SubAgentActivity', agent_thread_id: 'child' }),
	item({ type: 'function_call_output', call_id: 'a', output: 'spawned' }),
]);
const CHILD = log('child', [
	{ type: 'session_meta', payload: { id: 'child', parent_thread_id: 'main' } },
	item({ type: 'custom_tool_call', name: 'exec', input: 'text(1)', call_id: 'b' }),
	completed('child', { type: 'CommandExecution', ...SCRIPT, aggregated_output: '---\n' }),
	completed('child', { type: 'CommandExecution', ...SILENT, aggregated_output: null }),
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
	test('includes web actions of subagents in the observation', () => {
		expect.assertions(1);

		const action = { type: 'search', queries: ['one', 'two'] };
		const child = log('child', [
			item({ type: 'web_search_call', action }),
			completed('child', { type: 'WebSearch', query: 'one', action }),
		]);
		expect(rolloutReads([child], [])).toStrictEqual({
			calls: [
				{ type: 'value', name: 'web_search', value: action },
				{ type: 'value', name: 'web_search', value: { query: 'one', action } },
			],
			outputs: [],
		});
	});

	test('reads the calls and the outputs of every thread, the subagent included', () => {
		expect.assertions(1);

		expect(rolloutReads([MAIN, CHILD], [])).toStrictEqual({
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

	test('skips the calls of a restored recording', () => {
		expect.assertions(1);

		const continued = log('next', [
			...MAIN.lines,
			item({ type: 'custom_tool_call', name: 'exec', input: 'text(2)', call_id: 'd' }),
		]);
		expect(rolloutReads([continued], MAIN.lines)).toStrictEqual({
			calls: [{ type: 'text', name: 'exec', text: 'text(2)' }],
			outputs: [],
		});
	});

	test('counts the calls of a rollout that holds only a part of the restored recording', () => {
		expect.assertions(1);

		const forked = log('fork', [
			...MAIN.lines.slice(0, 2),
			item({ type: 'function_call_output', output: 'x' }),
		]);
		expect(rolloutReads([forked], MAIN.lines)).toStrictEqual({
			calls: [{ type: 'text', name: 'spawn_agent', text: SPAWN }],
			outputs: ['x'],
		});
	});

	test.for([
		['lacks the arguments of a call', item({ type: 'function_call', name: 'exec_command' })],
		[
			'lacks the command that code mode ran',
			completed('a', { type: 'CommandExecution', cwd: '/w', aggregated_output: null }),
		],
	] as const)('names the rollout and the line of a tool item that %s', ([, line]) => {
		expect.assertions(2);

		const logs = [log('a', [item({ type: 'message' }), line])];
		expect(() => rolloutReads(logs, [])).toThrow(RolloutLineError);
		expect(() => rolloutReads(logs, [])).toThrow(
			'Line 2 of the Codex rollout rollout-2026-01-01T00-00-00-a.jsonl does not parse.',
		);
	});

	test('skips the lines and the items of unknown types', () => {
		expect.assertions(1);

		const lines = [
			{ type: 'later_line', payload: [1] },
			item({ type: 'later_call', arguments: 'cat x' }),
		];
		expect(rolloutReads([log('a', lines)], [])).toStrictEqual({
			calls: [],
			outputs: [],
		});
	});
});

/** The lines of the rollout of `thread` under the name that Codex gives it. */
function log(thread: string, lines: readonly RolloutLine[]) {
	return { name: `rollout-2026-01-01T00-00-00-${thread}.jsonl`, lines };
}

function item(payload: JsonObject) {
	return { type: 'response_item', payload } satisfies RolloutLine;
}

/** The event of a step of a turn of `thread` that completed. */
function completed(thread: string, step: JsonObject) {
	return {
		type: 'event_msg',
		payload: { type: 'item_completed', thread_id: thread, item: step },
	} satisfies RolloutLine;
}
