import { expect, test } from 'vitest';

import { planRecordings, type TurnJob } from './plan/index.ts';
import type { RecordingAssertion } from './recording/index.ts';
import { summarizeAssertions } from './report.ts';

const assertion: RecordingAssertion = {
	turn: 'setup/ask',
	condition: 'plugin',
	generation: 2,
	checks: [{ id: 'scope.ts', result: 'FAIL' }],
	valid: false,
};

test('a failed ancestor blocks only its own descendants in the same Condition', () => {
	expect.assertions(3);
	const parent: TurnJob<string> = {
		turn: 'ask',
		condition: 'plugin',
		before: null,
		judgeSteps: 0,
		downstream: 0,
		priority: 1,
	};
	const other: TurnJob<string> = { ...parent, condition: 'baseline' };
	const child: TurnJob<string> = {
		turn: 'grant',
		condition: 'plugin',
		before: null,
		judgeSteps: 0,
		downstream: 0,
		priority: 2,
		parent,
	};
	const { starts, dependents } = planRecordings([
		{ case: { id: 'allow' }, turn: child },
		{ case: { id: 'deny' }, turn: parent },
		{ case: { id: 'again' }, turn: child },
		{ case: { id: 'independent' } },
		{ case: { id: 'other' }, turn: other },
	]);
	expect(starts.values().toArray()).toStrictEqual([child, parent, other]);
	const results = summarizeAssertions(
		new Map([
			[parent, assertion],
			[
				other,
				{
					...assertion,
					condition: 'baseline',
					generation: 4,
					valid: true,
					checks: [{ id: 'scope.ts', result: 'PASS' }],
				},
			],
		]),
		dependents,
	);
	expect(results.map(({ blocked }) => blocked)).toStrictEqual([['allow', 'deny', 'again'], []]);
	expect(results.map(({ generation }) => generation)).toStrictEqual([2, 4]);
});
