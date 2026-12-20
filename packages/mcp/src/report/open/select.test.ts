import { AscendoError } from '@ascendo/core';
import { expect, test } from 'vitest';

import { selectReports } from './select.ts';

const OLD = '0123456789abcdef0123456789abcdef';
const NEW = 'fedcba9876543210fedcba9876543210';

test('prefers the current Pin and falls back to the newest report', () => {
	expect.assertions(1);

	const selection = selectReports([
		{ harness: 'pinned', ids: [NEW, OLD], pin: OLD },
		{ harness: 'unpinned', ids: [NEW, OLD] },
		{ harness: 'cleaned', ids: [NEW], pin: OLD },
		{ harness: 'empty', ids: [] },
	]);

	expect(selection).toStrictEqual({
		reports: [
			{ harness: 'pinned', id: OLD, pinned: true },
			{ harness: 'unpinned', id: NEW, pinned: false },
			{ harness: 'cleaned', id: NEW, pinned: false },
		],
		missingPins: [{ harness: 'cleaned', report: OLD }],
	});
});

test('selects one Invocation across Harnesses by prefix', () => {
	expect.assertions(1);

	const selection = selectReports(
		[
			{ harness: 'first', ids: [NEW, OLD], pin: OLD },
			{ harness: 'second', ids: [OLD] },
			{ harness: 'third', ids: [NEW] },
		],
		'0123',
	);

	expect(selection).toStrictEqual({
		reports: [
			{ harness: 'first', id: OLD, pinned: true },
			{ harness: 'second', id: OLD, pinned: false },
		],
		missingPins: [],
	});
});

test('rejects a prefix that matches several reports of one Harness', () => {
	expect.assertions(1);

	const sibling = 'fedcba98765432100000000000000000';
	expect(() => selectReports([{ harness: 'first', ids: [NEW, sibling] }], 'fedc')).toThrow(
		AscendoError,
	);
});

test('rejects a selection without any report', () => {
	expect.assertions(2);

	expect(() => selectReports([{ harness: 'first', ids: [] }])).toThrow(AscendoError);
	expect(() => selectReports([{ harness: 'first', ids: [NEW] }], '0123')).toThrow(AscendoError);
});
