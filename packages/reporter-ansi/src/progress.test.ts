import type { FinishedRun } from '@ascendo/reporter';
import { expect, test } from 'vitest';

import { progressLine } from './progress.ts';

test('progress preserves a Run score alongside an unavailable grade and a Version Mismatch', () => {
	expect.assertions(1);
	const run: FinishedRun = {
		case: 'check-invoice',
		condition: 'plugin',
		attempt: 2,
		messages: [
			{
				case: 'check-invoice',
				id: 'session',
				checks: [],
				triggers: [],
				reused: true,
				session: { errors: [] },
				judgeSessions: [],
				pessimized: [],
				disclosed: [],
				directory: 'attempt',
			},
		],
		status: 'completed',
		score: 0.5,
		scoreUpper: 1,
		graders: [
			{
				kind: 'assertion',
				rationale: '',
				id: 'received',
				weight: 1,
				zeroOnFailure: false,
				reused: true,
				value: true,
			},
			{
				kind: 'assertion',
				id: 'total',
				weight: 1,
				zeroOnFailure: false,
				reused: false,
				value: null,
				rationale: 'The invoice was unavailable.',
			},
		],
		versions: { run: ['1.2.0'], judge: [] },
		stale: true,
		observed: {},
	};
	expect(
		progressLine(run, { finished: 2, total: 3, harness: 'example' }, (_, text) => text),
	).toBe(
		'[Runs 2/3] `example` `check-invoice` Plugin #2: Scored 50\u2013100%, 1 Unavailable, Reused Session and 1 of 2 Grades, Version Mismatch',
	);
});
