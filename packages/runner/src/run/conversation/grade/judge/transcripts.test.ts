import { expect, test } from 'vitest';

import { turnsOf } from './transcripts.ts';

test('only the common prefix of the branch uses prepared Transcripts', () => {
	expect.assertions(1);
	const sessions = [{ directory: 'ask' }, { directory: 'receipt' }, { directory: 'yes' }];
	expect(Array.from(turnsOf(sessions, 2))).toStrictEqual([
		{ name: '+turn-1', directory: 'ask', shared: true },
		{ name: '+turn-2', directory: 'receipt', shared: true },
		{ name: '+turn-3', directory: 'yes', shared: false },
	]);
});

test('the tenth Session changes the padding without changing the message order', () => {
	expect.assertions(2);
	const sessions = Array.from({ length: 10 }, (_, index) => ({ directory: String(index + 1) }));
	const turns = Array.from(turnsOf(sessions, 0));
	expect(turns.map(({ name }) => name)).toStrictEqual([
		'+turn-01',
		'+turn-02',
		'+turn-03',
		'+turn-04',
		'+turn-05',
		'+turn-06',
		'+turn-07',
		'+turn-08',
		'+turn-09',
		'+turn-10',
	]);
	expect(turns.map(({ directory }) => directory)).toStrictEqual([
		'1',
		'2',
		'3',
		'4',
		'5',
		'6',
		'7',
		'8',
		'9',
		'10',
	]);
});

test('a single Session can serve a later Judge group', () => {
	expect.assertions(1);
	expect(Array.from(turnsOf([{ directory: 'ask' }], 1))).toStrictEqual([
		{ name: '+turn-1', directory: 'ask', shared: true },
	]);
});
