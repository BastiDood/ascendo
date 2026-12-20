import { expect, test } from 'vitest';

import { reduce, WAITING, type AppEvent } from './state.ts';

const ID = '0123456789abcdef9876543210fedcba';
const FIRST = { harness: 'first', id: ID, base: `ascendo://reports/first/${ID}` };
const SECOND = { harness: 'second-2', id: ID, base: `ascendo://reports/second-2/${ID}` };
const REPORTS = [{ json: `${FIRST.base}.json` }, { json: `${SECOND.base}.json` }];

test('keeps report identity across Harnesses and rejects unrelated Resource links', () => {
	expect.assertions(1);
	const reports = [
		{ json: `ascendo://reports/first/${ID}.json` },
		{ json: `https://reports/first/${ID}.json` },
		{ json: `ascendo://reports/../${ID}.json` },
		{ json: 'ascendo://reports/first/01234567.json' },
		{ json: `ascendo://reports/second-2/${ID}.json` },
	];
	expect(reduce(WAITING, result({ reports }))).toStrictEqual({
		reports: [FIRST, SECOND],
		view: { report: FIRST, section: 'summary' },
	});
});

test('restores a saved view of a report in the Tool result', () => {
	expect.assertions(1);
	const saved = { base: SECOND.base, section: 'cases' };
	const state = reduce(WAITING, result({ reports: REPORTS, section: 'verdicts' }, saved));
	expect(state).toStrictEqual({
		reports: [FIRST, SECOND],
		view: { report: SECOND, section: 'cases' },
	});
});

test('opens the requested section when the saved view no longer applies', () => {
	expect.assertions(3);
	const [first] = REPORTS;
	const stale = { base: SECOND.base, section: 'cases' };
	expect(reduce(WAITING, result({ reports: [first], section: 'verdicts' }, stale))).toStrictEqual(
		{
			reports: [FIRST],
			view: { report: FIRST, section: 'verdicts' },
		},
	);
	expect(reduce(WAITING, result({ reports: [first], section: 'unknown' }))).toStrictEqual({
		reports: [FIRST],
		view: { report: FIRST, section: 'summary' },
	});
	const invalid = { base: FIRST.base, section: 'summary/missing' };
	expect(reduce(WAITING, result({ reports: [first] }, invalid))).toStrictEqual({
		reports: [FIRST],
		view: { report: FIRST, section: 'summary' },
	});
});

test('shows a message for a result that the App cannot navigate', () => {
	expect.assertions(3);
	expect(reduce(WAITING, { ...result({ reports: REPORTS }), isError: true })).toBeTypeOf(
		'string',
	);
	expect(reduce(WAITING, result({ reports: [] }))).toBeTypeOf('string');
	expect(reduce(WAITING, { ...result({ reports: REPORTS }), resources: false })).toBeTypeOf(
		'string',
	);
});

test('switches the Harness or the section and keeps the other', () => {
	expect.assertions(2);
	const opened = reduce(WAITING, result({ reports: REPORTS, section: 'verdicts' }));
	const harness = reduce(opened, { type: 'report', report: SECOND });
	expect(harness).toStrictEqual({
		reports: [FIRST, SECOND],
		view: { report: SECOND, section: 'verdicts' },
	});
	expect(reduce(harness, { type: 'section', section: 'cases' })).toStrictEqual({
		reports: [FIRST, SECOND],
		view: { report: SECOND, section: 'cases' },
	});
});

function result(content: unknown, saved: unknown = null) {
	return { type: 'result', content, isError: false, resources: true, saved } satisfies AppEvent;
}
