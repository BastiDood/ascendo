import { describe, expect, test } from 'vitest';

import { decodeEscapes, normalizeText } from './normalize.ts';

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

describe(decodeEscapes, () => {
	test('decodes each escape and an escaped UTF-8 sequence to its character', () => {
		expect.assertions(1);

		expect(decodeEscapes('file:///C:/run/%2Bplugins/caf%C3%A9%2fSKILL.md')).toBe(
			'file:///C:/run/+plugins/caf\u00E9/SKILL.md',
		);
	});

	test('keeps a % without two hex digits', () => {
		expect.assertions(1);

		expect(decodeEscapes('%CLAUDE_PLUGIN_ROOT% 100% %2')).toBe('%CLAUDE_PLUGIN_ROOT% 100% %2');
	});
});
