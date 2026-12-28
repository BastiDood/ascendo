import { expect, test } from 'vitest';

import { checkOf } from './cases/case.fixture.ts';
import { startOf, CaseStartStateError, graderSetOf, MissingGraderError } from './cases/shape.ts';

test.for([{ world: new Map<string, never>() }, { workspace: '+workspace' }])(
	'a Case with `after` rejects a start state of its own',
	start => {
		expect.assertions(2);
		expect(() => startOf('refund/yes', { after: 'refund/ask' }, start)).toThrow(
			CaseStartStateError,
		);
		expect(startOf('refund/ask', { session: {} }, start)).toMatchObject(start);
	},
);

test('every Case needs a Grader', () => {
	expect.assertions(2);
	expect(() => graderSetOf('refund/ask', { graders: [], judges: [] })).toThrow(
		MissingGraderError,
	);
	const { graders } = graderSetOf('refund/ask', { graders: [checkOf('asks.ts')], judges: [] });
	expect(graders).toHaveLength(1);
});
