import type { JsonObject } from 'type-fest';
import { describe, expect, test } from 'vitest';

import {
	countInherited,
	historyBoundary,
	RolloutLineError,
	readRollout,
	type RolloutLine,
	type RolloutLog,
} from './index.ts';
import { indexSkills, SkillRuns } from './invoked.ts';

describe(readRollout, () => {
	test('checks the restored file before skipping its complete lines', async () => {
		expect.assertions(3);

		const recorded = ['first', 'second'];

		await expect(
			countInherited(linesOf(['first', 'second', 'third']), linesOf(recorded)),
		).resolves.toBe(2);
		await expect(
			countInherited(linesOf(['first', 'other']), linesOf(recorded)),
		).rejects.toThrow('lost its recorded prefix');
		await expect(countInherited(linesOf(['first']), linesOf(recorded))).rejects.toThrow(
			'lost its recorded prefix',
		);
	});

	test('counts the skill that Codex added and the skill that a command read', async () => {
		expect.assertions(1);

		const skills = await runsOf(
			log(
				{ id: 'main', inherited: 0 },
				item({
					type: 'message',
					role: 'user',
					content: [{ type: 'input_text', text: '/s/greet/SKILL.md\nname: greet' }],
					internal_chat_message_metadata_passthrough: {
						content_item_kinds: ['skills.selected_skill_instructions'],
					},
				}),
				reading('triage'),
			),
		);
		expect(skills).toStrictEqual([
			{ kind: 'skill', name: 'greet', threadId: 'main' },
			{ kind: 'skill', name: 'triage', threadId: 'main' },
		]);
	});

	test('counts no skill that the thread inherited', async () => {
		expect.assertions(1);

		const skills = await runsOf(
			log({ id: 'fork', inherited: 2 }, reading('old'), reading('new')),
		);
		expect(skills).toStrictEqual([{ kind: 'skill', name: 'new', threadId: 'main' }]);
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

		const invalid = log({ id: 'a', inherited: 0 }, line);
		await expect(runsOf(invalid)).rejects.toThrow(RolloutLineError);
		await expect(runsOf(invalid)).rejects.toThrow(
			'Line 2 of the Codex rollout `rollout-2026-01-01T00-00-00-a.jsonl` does not parse.',
		);
	});

	test('skips the lines and the items of unknown types', async () => {
		expect.assertions(1);

		const unknown = log(
			{ id: 'a', inherited: 0 },
			{ type: 'later_line', payload: [1] },
			item({ type: 'later_call', arguments: 'cat x' }),
		);
		await expect(runsOf(unknown)).resolves.toStrictEqual([]);
	});
});

async function runsOf(rollout: RolloutLog) {
	const skills = new SkillRuns(indexSkills({ skills: [], ignoreCase: false }), 'main');
	await readRollout(skills, rollout);
	return skills.values().toArray();
}

/** A command that read the skill `name`. */
function reading(name: string) {
	return completed('fork', {
		type: 'CommandExecution',
		status: 'completed',
		exit_code: 0,
		command: ['cat', `skills/${name}/SKILL.md`],
		cwd: 'file:///w',
		aggregated_output: `name: ${name}`,
	});
}

/** The body starts at ordinal one after the metadata. */
function log(boundary: RolloutLog['boundary'], ...lines: readonly RolloutLine[]) {
	return {
		name: `rollout-2026-01-01T00-00-00-${boundary.id}.jsonl`,
		boundary,
		entries: lines
			.values()
			.map((line, index) => [index + 1, line] as const)
			.toArray(),
	};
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

async function* linesOf(lines: readonly string[]) {
	yield* await Promise.resolve(lines);
}
