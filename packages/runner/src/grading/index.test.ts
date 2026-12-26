import { expect, test } from 'vitest';

import { caseOf, checkOf, judgeOf } from '#suite/discover/cases/case.fixture.ts';

import { gradingOf } from './index.ts';

test('an earlier message runs only the Graders that can end the conversation', () => {
	expect.assertions(4);
	const blocker = checkOf('asks.ts', { blockOnFailure: true });
	const strict = judgeOf('names-order.md', { blockOnFailure: true });
	const ask = caseOf({
		id: 'refund/ask',
		graders: [blocker, checkOf('polite.ts')],
		judges: [strict, judgeOf('tone.md')],
	});
	const yes = caseOf({ id: 'refund/yes', after: ask });
	const { graders: checked, judges: judged } = gradingOf([ask, yes], ask);
	expect(checked).toStrictEqual([blocker]);
	expect(judged).toStrictEqual([strict]);

	const { graders: own, judges: all } = gradingOf([ask], ask);
	expect(own).toHaveLength(2);
	expect(all).toHaveLength(2);
});
