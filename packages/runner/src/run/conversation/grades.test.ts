import { expect, test } from 'vitest';

import { caseOf, judgeOf } from '#suite/discover/cases/case.fixture.ts';

import { sharedTranscriptsOf } from './grades.ts';

const judged = caseOf({ judges: [judgeOf('answer.md')] });
const root = { case: judged, path: [0], isSelected: false, isFollowed: true } as const;
const followup = { case: judged, path: [0, 1], isSelected: true, isFollowed: false } as const;

test('only overlapping Judge groups share preparation', () => {
	expect.assertions(4);
	expect(sharedTranscriptsOf([root, followup])).toStrictEqual(new Set<number>());
	expect(sharedTranscriptsOf([{ ...root, isSelected: true }])).toStrictEqual(new Set<number>());
	expect(sharedTranscriptsOf([root, followup, { ...followup, path: [0, 2] }])).toStrictEqual(
		new Set([0]),
	);
	const gate = caseOf({ judges: [judgeOf('gate.md', { blockOnFailure: true })] });
	expect(sharedTranscriptsOf([{ ...root, case: gate }, followup])).toStrictEqual(new Set([0]));
});

test('a Blocking Grader can stage the same prefix before the other Judges', () => {
	expect.assertions(2);
	const both = caseOf({
		judges: [judgeOf('gate.md', { blockOnFailure: true }), judgeOf('answer.md')],
	});
	expect(sharedTranscriptsOf([root, { ...followup, case: both }])).toStrictEqual(
		new Set<number>(),
	);
	expect(
		sharedTranscriptsOf([
			root,
			{ ...followup, case: both },
			{ ...followup, case: caseOf(), path: [0, 1, 2] },
		]),
	).toStrictEqual(new Set([0, 1]));
});
