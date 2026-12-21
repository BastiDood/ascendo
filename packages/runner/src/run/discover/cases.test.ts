import { describe, expect, test } from 'vitest';

import { groupCaseFiles, NestedCaseError } from './cases.ts';
import { MissingPromptError } from './layout.ts';

describe('case grouping', () => {
	test('groups the prompt, the world, the workspace, the graders, and the judges by case', () => {
		expect.assertions(1);

		const { cases } = groupCaseFiles([
			'+cases/triage/+graders/writes-summary.ts',
			'+cases/triage/+prompt.md',
			'+cases/triage/+workspace',
			'+cases/triage/+graders/complete.md',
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
					{ id: 'cites-issue.ts', file: '+cases/triage/+graders/cites-issue.ts' },
					{ id: 'writes-summary.ts', file: '+cases/triage/+graders/writes-summary.ts' },
				],
				judges: [
					{
						id: 'answers-directly.md',
						file: '+cases/triage/+graders/answers-directly.md',
					},
					{ id: 'complete.md', file: '+cases/triage/+graders/complete.md' },
				],
			},
		]);
	});

	test('ignores private cases and private graders', () => {
		expect.assertions(1);

		const { cases } = groupCaseFiles([
			'+cases/_draft/+prompt.md',
			'+cases/triage/+prompt.md',
			'+cases/triage/+graders/_helpers.ts',
			'+cases/triage/+graders/cites-issue.test.ts',
			'+cases/triage/+graders/_old/+graders/cites-issue.ts',
		]);

		expect(cases).toStrictEqual([
			{ id: 'triage', prompt: '+cases/triage/+prompt.md', graders: [], judges: [] },
		]);
	});

	test('takes the path below the cases as the ID, whatever the depth of its groups', () => {
		expect.assertions(1);

		const { cases } = groupCaseFiles([
			'+cases/tracker/search/stale/+prompt.md',
			'+cases/tracker/search/stale/+workspace',
			'+cases/tracker/search/stale/+graders/cites-issue.ts',
			'+cases/tracker-x/stale/+prompt.md',
			'+cases/tracker/create/+prompt.md',
			'+cases/tracker/create-issue/+prompt.md',
		]);

		expect(cases).toStrictEqual([
			{
				id: 'tracker-x/stale',
				prompt: '+cases/tracker-x/stale/+prompt.md',
				graders: [],
				judges: [],
			},
			{
				id: 'tracker/create',
				prompt: '+cases/tracker/create/+prompt.md',
				graders: [],
				judges: [],
			},
			{
				id: 'tracker/create-issue',
				prompt: '+cases/tracker/create-issue/+prompt.md',
				graders: [],
				judges: [],
			},
			{
				id: 'tracker/search/stale',
				prompt: '+cases/tracker/search/stale/+prompt.md',
				workspace: '+cases/tracker/search/stale/+workspace',
				graders: [
					{
						id: 'cites-issue.ts',
						file: '+cases/tracker/search/stale/+graders/cites-issue.ts',
					},
				],
				judges: [],
			},
		]);
	});

	test('ignores every case below a private group', () => {
		expect.assertions(1);

		const { cases } = groupCaseFiles(['+cases/tracker/_wip/search/+prompt.md']);
		expect(cases).toStrictEqual([]);
	});

	test('rejects Case files in a Group as a Case without a prompt', () => {
		expect.assertions(1);

		expect(() =>
			groupCaseFiles(['+cases/tracker/+world.ts', '+cases/tracker/search/+prompt.md']),
		).toThrow(MissingPromptError);
	});

	test('rejects a case at any depth inside another case', () => {
		expect.assertions(1);

		expect(() =>
			groupCaseFiles(['+cases/tracker/+prompt.md', '+cases/tracker/search/stale/+prompt.md']),
		).toThrow(new NestedCaseError('tracker/search/stale', 'tracker'));
	});
});
