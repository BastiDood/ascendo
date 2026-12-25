import type { ReportedRecording, TurnSummary } from '@ascendo/reporter';
import { expect, test } from 'vitest';

import { turnRows } from './rows.ts';

const SKILL = { plugin: 'probe', kind: 'skill', name: 'review' } as const;

test('failed checks precede missed and unexpected Triggers', () => {
	expect.assertions(1);
	const recordings = [
		recording('a/fired', 'PASS'),
		recording('b/missed', 'PASS'),
		recording('c/unexpected', 'PASS'),
		recording('d/unavailable', 'UNAVAILABLE'),
	];
	const turns = [
		turn('a/fired', { checked: ['skill'], expected: [{ ...SKILL, fired: 1 }], unexpected: [] }),
		turn('b/missed', {
			checked: ['skill'],
			expected: [{ ...SKILL, fired: 0 }],
			unexpected: [],
		}),
		turn('c/unexpected', {
			checked: ['skill'],
			expected: [],
			unexpected: [{ ...SKILL, fired: 1 }],
		}),
		turn('d/unavailable', { checked: ['skill'], expected: [], unexpected: [] }),
	];
	expect(turnRows({ turns, recordings }).map(({ turn: { id } }) => id)).toStrictEqual([
		'd/unavailable',
		'b/missed',
		'c/unexpected',
		'a/fired',
	]);
});

function turn(id: string, triggers: TurnSummary['triggers']) {
	return { id, cases: ['review'], recordings: 1, triggers };
}

function recording(id: string, result: ReportedRecording['checks'][number]['result']) {
	return {
		id,
		turn: id,
		condition: 'plugin',
		triggers: [],
		checks: [{ id: 'state.ts', result }],
		blocked: [],
		session: { errors: [] },
		pessimized: [],
		disclosed: [],
		directory: id,
	} satisfies ReportedRecording;
}
