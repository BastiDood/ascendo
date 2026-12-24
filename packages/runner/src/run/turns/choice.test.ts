import { describe, expect, test } from 'vitest';

import { chooseRecording } from './choice.ts';

const LOCAL = { id: 'local', runs: 2, local: true };
const SHARED = { id: 'shared', runs: 3, local: false };

describe(chooseRecording, () => {
	test('takes a complete recording of another machine before an incomplete local one', () => {
		expect.assertions(1);

		expect(chooseRecording(3, [LOCAL, SHARED])).toStrictEqual(SHARED);
	});

	test('never continues an incomplete recording of another machine', () => {
		expect.assertions(2);

		expect(chooseRecording(5, [LOCAL, SHARED])).toStrictEqual(LOCAL);
		expect(chooseRecording(5, [SHARED])).toBeUndefined();
	});

	test('takes the local recording with the most runs, the earliest on a tie', () => {
		expect.assertions(1);

		const other = { ...LOCAL, id: 'other' };
		const empty = { ...LOCAL, id: 'empty', runs: 0 };
		expect(chooseRecording(3, [empty, LOCAL, other])).toStrictEqual(LOCAL);
	});
});
