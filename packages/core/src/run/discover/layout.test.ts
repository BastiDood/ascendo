import { describe, expect, test } from 'vitest';

import { groupTaskFiles, MissingPromptError } from './layout.ts';

describe('task grouping', () => {
	test('groups the prompt, the world, the workspace, the graders, and the judges by task', () => {
		expect.assertions(1);

		const tasks = groupTaskFiles([
			'tasks/triage/+graders/writes-summary.ts',
			'tasks/triage/+prompt.md',
			'tasks/triage/+workspace',
			'tasks/triage/+graders/answers-directly.md',
			'tasks/triage/+world.ts',
			'tasks/triage/+graders/cites-issue.ts',
			'tasks/greet/+prompt.md',
		]);

		expect(tasks).toStrictEqual([
			{ id: 'greet', prompt: 'tasks/greet/+prompt.md', graders: [], judges: [] },
			{
				id: 'triage',
				prompt: 'tasks/triage/+prompt.md',
				world: 'tasks/triage/+world.ts',
				workspace: 'tasks/triage/+workspace',
				graders: [
					{ id: 'cites-issue', file: 'tasks/triage/+graders/cites-issue.ts' },
					{ id: 'writes-summary', file: 'tasks/triage/+graders/writes-summary.ts' },
				],
				judges: [
					{ id: 'answers-directly', file: 'tasks/triage/+graders/answers-directly.md' },
				],
			},
		]);
	});

	test('ignores private tasks and private graders', () => {
		expect.assertions(1);

		const tasks = groupTaskFiles([
			'tasks/_draft/+prompt.md',
			'tasks/triage/+prompt.md',
			'tasks/triage/+graders/_helpers.ts',
			'tasks/triage/+graders/cites-issue.test.ts',
		]);

		expect(tasks).toStrictEqual([
			{ id: 'triage', prompt: 'tasks/triage/+prompt.md', graders: [], judges: [] },
		]);
	});

	test('rejects a task without a prompt', () => {
		expect.assertions(1);

		expect(groupWithoutPrompt).toThrow(MissingPromptError);
	});
});

function groupWithoutPrompt() {
	return groupTaskFiles(['tasks/triage/+world.ts']);
}
