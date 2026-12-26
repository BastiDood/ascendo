import { skill } from '@ascendo/core/presets';
import { describe, expect, test } from 'vitest';

import { parentGradingOf } from './cases/groups.ts';
import {
	EmptyGroupError,
	groupCaseFiles,
	GroupConfigPlacementError,
	MissingPromptError,
} from './cases/index.ts';
import {
	inheritGrading,
	GraderModule,
	GroupConfigModule,
	inheritGrader,
	inheritJudge,
	InvalidSuiteFileError,
	JudgeFields,
	parseSuiteFile,
	parsePrompt,
} from './parse/index.ts';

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
		const defaults = {
			minPassRateChange: { source: '+config.ts', limit: { passes: 1, per: 4 } },
			maxPassRateDrop: { source: '+config.ts', limit: { passes: 1, per: 3 } },
			maxEffectDrop: null,
		};
		const tracker = '+cases/tracker/+config.ts';
		const { default: group } = GroupConfigModule.parse({
			default: {
				grader: {
					enforcement: {
						plugin: {
							maxFailureRate: { failures: 1, per: 3 },
							minResolutionRate: { resolved: 6, per: 8 },
						},
						pin: { maxEffectDrop: { passes: 6, per: 4 } },
					},
				},
				judge: { votes: 5 },
			},
		});
		const parentGrading = parentGradingOf(
			{
				grader: {
					zeroOnFailure: true,
					blockOnFailure: false,
					reliability: null,
					resolution: null,
					comparisons: defaults,
				},
				judge: { votes: 3 },
			},
			new Map([
				['tracker', group],
				['tracker/search', { grader: { zeroOnFailure: false } }],
			]),
		);

		const resumed = parsePrompt({
			role: 'target',
			after: 'intake/greet',
			grader: {
				enforcement: { plugin: { minPassRate: null }, pin: { maxPassRateDrop: null } },
			},
		});
		const file = '+cases/tracker/search/issues/stale/+prompt.md';
		const grading = inheritGrading(parentGrading('tracker/search/issues/stale'), resumed, file);
		const groupComparisons = {
			...defaults,
			maxEffectDrop: { source: tracker, limit: { passes: 3, per: 2 } },
		};
		const caseComparisons = {
			...groupComparisons,
			maxPassRateDrop: { source: file, limit: null },
		};

		expect(grading).toStrictEqual({
			grader: {
				zeroOnFailure: false,
				blockOnFailure: false,
				reliability: { policy: 'minPassRate', source: file, limit: null },
				resolution: {
					policy: 'minResolutionRate',
					source: tracker,
					limit: { resolved: 3, per: 4 },
				},
				comparisons: caseComparisons,
			},
			judge: { votes: 5 },
		});

		const check = '+cases/tracker/search/issues/stale/+graders/check.ts';
		const { used } = skill({ name: 'refund' });
		const { default: grader } = GraderModule.parse({
			default: {
				check: used,
				zeroOnFailure: true,
				enforcement: { pin: { maxEffectDrop: null } },
			},
		});
		expect(inheritGrader(grading.grader, grader, check)).toStrictEqual({
			check: grader.check,
			cache: true,
			weight: 1,
			zeroOnFailure: true,
			blockOnFailure: false,
			reliability: { policy: 'minPassRate', source: file, limit: null },
			resolution: {
				policy: 'minResolutionRate',
				source: tracker,
				limit: { resolved: 3, per: 4 },
			},
			comparisons: { ...caseComparisons, maxEffectDrop: { source: check, limit: null } },
		});

		const judge = '+cases/tracker/search/issues/stale/+graders/reply.md';
		expect(
			inheritJudge(
				grading,
				JudgeFields.parse({
					votes: 1,
					enforcement: {
						plugin: { minPassRate: { passes: 2, per: 6 }, minResolutionRate: null },
						baseline: { minPassRateChange: { passes: -3, per: 9 } },
						pin: { maxPassRateDrop: { passes: 0, per: 5 } },
					},
				}),
				judge,
			),
		).toStrictEqual({
			weight: 1,
			zeroOnFailure: false,
			blockOnFailure: false,
			reliability: { policy: 'minPassRate', source: judge, limit: { passes: 1, per: 3 } },
			resolution: { policy: 'minResolutionRate', source: judge, limit: null },
			comparisons: {
				...caseComparisons,
				minPassRateChange: { source: judge, limit: { passes: -1, per: 3 } },
				maxPassRateDrop: { source: judge, limit: { passes: 0, per: 1 } },
			},
			votes: 1,
		});

		const prompt = parsePrompt({ role: 'target', judge: { votes: 2 } });
		expect(inheritGrading(parentGrading('tracker/open'), prompt, 'open.md')).toStrictEqual({
			grader: {
				zeroOnFailure: true,
				blockOnFailure: false,
				reliability: {
					policy: 'maxFailureRate',
					limit: { failures: 1, per: 3 },
					source: tracker,
				},
				resolution: {
					policy: 'minResolutionRate',
					source: tracker,
					limit: { resolved: 3, per: 4 },
				},
				comparisons: groupComparisons,
			},
			judge: { votes: 2 },
		});

		expect(inheritGrading(parentGrading('tracker-x/open'), prompt, 'open.md')).toStrictEqual({
			grader: {
				zeroOnFailure: true,
				blockOnFailure: false,
				reliability: null,
				resolution: null,
				comparisons: defaults,
			},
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
		{ grader: { enforcement: { plugin: { maxFailureRate: undefined } } } },
		// oxlint-disable-next-line no-restricted-globals -- Explicit undefined must fail validation.
		{ grader: { enforcement: { pin: { maxEffectDrop: undefined } } } },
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
