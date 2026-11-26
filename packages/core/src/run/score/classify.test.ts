import { describe, expect, test } from 'vitest';

import { classify, severityOf } from './classify.ts';

describe(classify, () => {
	test('an arm without usable runs is inconclusive', () => {
		expect.assertions(2);

		expect(classify(arm(0, 0), arm(3, 3))).toBe('INCONCLUSIVE');
		expect(classify(arm(3, 3), arm(0, 0))).toBe('INCONCLUSIVE');
	});

	test('every plugin run passing is decisive, an improvement, or inert by the baseline', () => {
		expect.assertions(3);

		expect(classify(arm(3, 3), arm(0, 3))).toBe('DECISIVE');
		expect(classify(arm(3, 3), arm(1, 3))).toBe('IMPROVEMENT');
		expect(classify(arm(3, 3), arm(3, 3))).toBe('INERT');
	});

	test('some plugin runs passing is flaky only while the plugin still does better', () => {
		expect.assertions(4);

		expect(classify(arm(1, 3), arm(0, 3))).toBe('FLAKY');
		expect(classify(arm(2, 3), arm(1, 3))).toBe('FLAKY');
		expect(classify(arm(1, 3), arm(2, 3))).toBe('REGRESSION');
		expect(classify(arm(1, 3), arm(1, 3))).toBe('REGRESSION');
	});

	test('no plugin run passing is a regression', () => {
		expect.assertions(2);

		expect(classify(arm(0, 3), arm(0, 3))).toBe('REGRESSION');
		expect(classify(arm(0, 3), arm(3, 3))).toBe('REGRESSION');
	});

	test('rates compare arms with different numbers of usable runs', () => {
		expect.assertions(2);

		expect(classify(arm(2, 2), arm(1, 3))).toBe('IMPROVEMENT');
		expect(classify(arm(1, 2), arm(1, 3))).toBe('FLAKY');
	});
});

function arm(passes: number, usable: number) {
	return { passes, usable };
}

describe(severityOf, () => {
	test('a regression sorts before a decisive task', () => {
		expect.assertions(1);

		expect(severityOf('REGRESSION')).toBeLessThan(severityOf('DECISIVE'));
	});
});
