import type { FinishedRun, ReportedRecording } from '@ascendo/reporter';
import { assert, expect, test } from 'vitest';

import { historiesOf } from './histories.ts';

const TURNS = [
	turn('setup/choose', 'setup/open'),
	turn('setup/confirm', 'setup/choose'),
	turn('setup/open'),
];

test('follows the Recordings that the Runs of the Case saw from the first Turn on', () => {
	expect.assertions(2);
	const open = recording('open', 'setup/open');
	const { steps, skipped } = historyWith(
		[
			// Another Case continues this one.
			recording('other', 'setup/open'),
			open,
			{ ...recording('choose', 'setup/choose'), continues: 'open' },
			{ ...recording('confirm', 'setup/confirm'), continues: 'choose' },
		],
		'confirm',
	);
	expect(steps.map(({ turn, recordings: { plugin } }) => [turn, plugin?.id])).toStrictEqual([
		['setup/open', 'open'],
		['setup/choose', 'choose'],
		['setup/confirm', 'confirm'],
	]);
	expect(skipped.size).toBe(0);
});

test('a failed check ends the history of its Condition', () => {
	expect.assertions(2);
	const { steps, skipped } = historyWith([
		recording('open', 'setup/open'),
		{ ...recording('choose', 'setup/choose'), continues: 'open', blocked: ['refund'] },
	]);
	const reached = steps.map(({ turn, recordings }) => [
		turn,
		Object.values(recordings).map(({ id }) => id),
	]);
	expect(reached).toStrictEqual([
		['setup/open', ['open']],
		['setup/choose', ['choose']],
		['setup/confirm', []],
	]);
	expect([...skipped]).toStrictEqual(['plugin']);
});

function historyWith(recordings: readonly ReportedRecording[], continues?: string) {
	const empty = {
		summary: { runs: 0, passes: 0, total: 0, passAtK: [], passHatK: [], finished: 0 },
		graders: [],
	};
	const summary = {
		id: 'refund',
		after: 'setup/confirm',
		role: 'target',
		plugin: empty,
		baseline: empty,
		triggers: { checked: [], expected: [], unexpected: [] },
		flags: [],
		enforcement: { passed: [], failed: [], unresolved: [], cleared: [] },
		reuse: {},
	} as const;
	const run: FinishedRun = {
		case: 'refund',
		condition: 'plugin',
		attempt: 1,
		status: 'completed',
		score: 1,
		passed: true,
		graders: [],
		triggers: [],
		reused: false,
		versions: { run: ['1'], judge: [] },
		stale: false,
		session: { errors: [] },
		observed: { whole: [], excerpts: {} },
		pessimized: [],
		disclosed: [],
		judgeSessions: [],
		directory: 'run',
	};
	const runs = typeof continues === 'undefined' ? [] : [{ ...run, continues }];
	const history = historiesOf({ cases: [summary], turns: TURNS, recordings, runs }).get('refund');
	assert(typeof history !== 'undefined');
	return history;
}

function turn(id: string, after?: string) {
	const summary = {
		id,
		cases: ['refund'],
		recordings: 1,
		triggers: { checked: [], expected: [], unexpected: [] },
	};
	return typeof after === 'undefined' ? summary : { ...summary, after };
}

function recording(id: string, turn: string) {
	return {
		id,
		turn,
		condition: 'plugin',
		triggers: [],
		checks: [],
		blocked: [],
		session: { errors: [] },
		pessimized: [],
		disclosed: [],
		directory: id,
	} satisfies ReportedRecording;
}
