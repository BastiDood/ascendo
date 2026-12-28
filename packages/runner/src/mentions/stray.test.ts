import { expect, test } from 'vitest';

import { straysAt } from './stray.ts';

test.for([
	['a plain path', '/shared/units.md', 1, false, true],
	['a name that starts with a known one', '/skills2/a.md', 7, false, true],
	['a glob after a wrong start', '/shared/*.md', 1, false, false],
	['a regular expression', '/docs?/a.md', 4, false, false],
	['a glob', '/*/units.md', 1, false, false],
	['a variable within a name', '/ski$x/a.md', 4, false, false],
	['the end of the text', '/', 1, false, false],
	['a short name of Windows', '/progra~1/a.md', 1, false, false],
	['another extension', '/run.js', 5, false, false],
	['the packages', '/node_modules/yaml/index.js', 1, false, false],
	['the packages below another directory', '/shared/node_modules/a.js', 1, false, false],
	['a letter that can be an escape', '/node -v', 1, true, false],
	['a letter after one that can be an escape', '/node -v', 3, true, false],
	['the same letter without a backslash', '/node -v', 3, false, true],
	['an alternative of a regular expression', '/shared|triage/SKILL', 1, false, false],
	['a class of a regular expression', '/w', 1, true, false],
	['a letter that no escape has', '/shared', 1, true, true],
] as const)('tells whether a text leaves for no file: %s', ([, text, left, escapes, expected]) => {
	expect.assertions(1);

	expect(straysAt(text, left, { elsewhere: false, escapes })).toBe(expected);
});

test('strays when the text names another plugin whatever follows', () => {
	expect.assertions(1);

	expect(straysAt('/tracker/*', 1, { elsewhere: true, escapes: true })).toBe(true);
});
