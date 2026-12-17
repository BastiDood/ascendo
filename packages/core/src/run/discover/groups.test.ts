import { describe, expect, test } from 'vitest';

import {
	EmptyGroupError,
	groupCaseFiles,
	GroupConfigPlacementError,
	MissingPromptError,
} from './cases.ts';
import { parentGradingOf } from './groups.ts';
import {
	inheritGrading,
	GroupConfigModule,
	inheritFailures,
	inheritJudge,
	InvalidSuiteFileError,
	JudgeFields,
	parseSuiteFile,
	PromptFrontMatter,
} from './parse.ts';

describe('group layout', () => {
	test('collects Group configurations separately from public Cases in Suite order', () => {
		expect.assertions(2);
		const { cases, groups } = groupCaseFiles([
			'+cases/tracker/search/stale/+prompt.md',
			'+cases/tracker/search/+config.ts',
			'+cases/tracker/_draft/+config.ts',
			'+cases/tracker/_draft/search/+prompt.md',
			'+cases/tracker/+config.ts',
			'+cases/tracker-x/open/+prompt.md',
			'+cases/+config.ts',
			'+cases/+other/tracker/+config.ts',
		]);

		expect(cases.map(({ id }) => id)).toStrictEqual(['tracker-x/open', 'tracker/search/stale']);
		expect(groups.entries().toArray()).toStrictEqual([
			['tracker', '+cases/tracker/+config.ts'],
			['tracker/search', '+cases/tracker/search/+config.ts'],
		]);
	});

	test.for([[], ['+cases/tracker/_draft/open/+prompt.md'], ['+cases/tracker-x/open/+prompt.md']])(
		'requires a public descendant Case for each Group configuration %o',
		descendants => {
			expect.assertions(1);
			const file = '+cases/tracker/+config.ts';
			expect(() => groupCaseFiles([file, ...descendants])).toThrow(new EmptyGroupError(file));
		},
	);

	test('preserves discovery errors for Case files below a reserved name', () => {
		expect.assertions(1);
		expect(() => groupCaseFiles(['+cases/tracker/+other/+prompt.md'])).toThrow(
			new MissingPromptError('tracker'),
		);
	});

	test.for(['tracker', 'tracker/search/more'])(
		'rejects a Group config inside a Case (%s)',
		id => {
			expect.assertions(1);
			const file = `+cases/${id}/+config.ts`;
			expect(() => groupCaseFiles(['+cases/tracker/+prompt.md', file])).toThrow(
				new GroupConfigPlacementError(file, 'tracker'),
			);
		},
	);

	test('rejects Case files in a directory with only a Group configuration', () => {
		expect.assertions(1);
		expect(() =>
			groupCaseFiles(['+cases/tracker/+config.ts', '+cases/tracker/+world.ts']),
		).toThrow(new MissingPromptError('tracker'));
	});
});

describe('group configuration', () => {
	test('inherits each setting through nested Groups and applies local Case and Grader overrides', () => {
		expect.assertions(5);
		const parentGrading = parentGradingOf(
			{
				grader: { zeroOnFailure: true, maxFailureRate: null, limitSource: null },
				judge: { votes: 3 },
			},
			new Map([
				[
					'tracker',
					{ grader: { maxFailureRate: { failures: 1, per: 3 } }, judge: { votes: 5 } },
				],
				['tracker/search', { grader: { zeroOnFailure: false } }],
			]),
		);

		const resumed = PromptFrontMatter.parse({
			role: 'target',
			after: 'intake/greet',
			grader: { maxFailureRate: null },
		});
		const file = '+cases/tracker/search/issues/stale/+prompt.md';
		const grading = inheritGrading(parentGrading('tracker/search/issues/stale'), resumed, file);

		expect(grading).toStrictEqual({
			grader: { zeroOnFailure: false, maxFailureRate: null, limitSource: file },
			judge: { votes: 5 },
		});

		expect(inheritFailures(grading.grader, { zeroOnFailure: true }, 'check.ts')).toStrictEqual({
			zeroOnFailure: true,
			maxFailureRate: null,
			limitSource: file,
		});

		expect(
			inheritJudge(
				grading,
				JudgeFields.parse({ votes: 1, maxFailureRate: { failures: 0, per: 3 } }),
				'reply.md',
			),
		).toStrictEqual({
			weight: 1,
			zeroOnFailure: false,
			maxFailureRate: { failures: 0, per: 1 },
			limitSource: 'reply.md',
			votes: 1,
		});

		const prompt = PromptFrontMatter.parse({ role: 'target', judge: { votes: 2 } });
		expect(inheritGrading(parentGrading('tracker/open'), prompt, 'open.md')).toStrictEqual({
			grader: {
				zeroOnFailure: true,
				maxFailureRate: { failures: 1, per: 3 },
				limitSource: '+cases/tracker/+config.ts',
			},
			judge: { votes: 2 },
		});

		expect(inheritGrading(parentGrading('tracker-x/open'), prompt, 'open.md')).toStrictEqual({
			grader: { zeroOnFailure: true, maxFailureRate: null, limitSource: null },
			judge: { votes: 2 },
		});
	});

	test.for([
		{ harness: 'stub' },
		{ session: {} },
		{ votes: 3 },
		{ judge: { votes: 0 } },
		{ judge: { votes: 1.5 } },
		{ judge: { weight: 2 } },
		{ grader: { zeroOnFailure: 'false' } },
		// oxlint-disable-next-line no-restricted-globals -- Explicit undefined must fail validation.
		{ grader: { maxFailureRate: undefined } },
		// oxlint-disable-next-line no-restricted-globals -- Explicit undefined must fail validation.
		{ grader: undefined },
	])('rejects unsupported or invalid Group settings %o', fields => {
		expect.assertions(1);
		const file = '+cases/tracker/search/+config.ts';
		expect(() =>
			parseSuiteFile(file, () => GroupConfigModule.parse({ default: fields })),
		).toThrow(InvalidSuiteFileError);
	});
});
