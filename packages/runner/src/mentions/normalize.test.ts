import { describe, expect, test } from 'vitest';

import { normalizeText } from './normalize.ts';

describe(normalizeText, () => {
	test('turns every run of separators into one /', () => {
		expect.assertions(2);

		expect(normalizeText('C:\\\\run//+plugins\\/tracker\\')).toBe('c:/run/+plugins/tracker/');
		expect(normalizeText('//server/share')).toBe('/server/share');
	});

	test('composes and lowers every character', () => {
		expect.assertions(1);

		expect(normalizeText('Skills/CAFE\u0301/SKILL.md')).toBe('skills/caf\u00E9/skill.md');
	});
});
