import { describe, expect, test } from 'vitest';

import { groupCaseFiles, MissingPromptError } from './cases.ts';

describe('case grouping', () => {
	test('groups the prompt, the world, the workspace, the graders, and the judges by case', () => {
		expect.assertions(1);

		const cases = groupCaseFiles([
			'+cases/triage/+graders/writes-summary.ts',
			'+cases/triage/+prompt.md',
			'+cases/triage/+workspace',
			'+cases/triage/+graders/answers-directly.md',
			'+cases/triage/+world.ts',
			'+cases/triage/+graders/cites-issue.ts',
			'+cases/greet/+prompt.md',
		]);

		expect(cases).toStrictEqual([
			{ id: 'greet', prompt: '+cases/greet/+prompt.md', graders: [], judges: [] },
			{
				id: 'triage',
				prompt: '+cases/triage/+prompt.md',
				world: '+cases/triage/+world.ts',
				workspace: '+cases/triage/+workspace',
				graders: [
					{ id: 'cites-issue', file: '+cases/triage/+graders/cites-issue.ts' },
					{ id: 'writes-summary', file: '+cases/triage/+graders/writes-summary.ts' },
				],
				judges: [
					{ id: 'answers-directly', file: '+cases/triage/+graders/answers-directly.md' },
				],
			},
		]);
	});

	test('ignores private cases and private graders', () => {
		expect.assertions(1);

		const cases = groupCaseFiles([
			'+cases/_draft/+prompt.md',
			'+cases/triage/+prompt.md',
			'+cases/triage/+graders/_helpers.ts',
			'+cases/triage/+graders/cites-issue.test.ts',
		]);

		expect(cases).toStrictEqual([
			{ id: 'triage', prompt: '+cases/triage/+prompt.md', graders: [], judges: [] },
		]);
	});

	test('rejects a case without a prompt', () => {
		expect.assertions(1);

		expect(groupWithoutPrompt).toThrow(MissingPromptError);
	});
});

function groupWithoutPrompt() {
	return groupCaseFiles(['+cases/triage/+world.ts']);
}
