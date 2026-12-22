import { describe, expect, test } from 'vitest';

import { isInert, parsePluginFile, PluginParseError, stringsIn } from './index.ts';

const encoder = new TextEncoder();

describe(parsePluginFile, () => {
	test('names the plugin and the file of an error and keeps the error as its cause', () => {
		expect.assertions(1);

		const cause = new SyntaxError('Unexpected token.');

		expect(() =>
			parsePluginFile('probe', 'skills/a/SKILL.md', encoder.encode('text'), () => {
				throw cause;
			}),
		).toThrow(
			expect.objectContaining({
				name: PluginParseError.name,
				plugin: 'probe',
				path: 'skills/a/SKILL.md',
				cause,
			}),
		);
	});
});

describe(stringsIn, () => {
	test('yields each text at any depth and skips every other value', () => {
		expect.assertions(1);

		const value = { name: 'probe', skills: ['./a', { path: './b' }], strict: true, version: 1 };
		expect(stringsIn(value).toArray()).toStrictEqual(['probe', './a', './b']);
	});
});

describe(isInert, () => {
	test('takes only a Markdown file as text', () => {
		expect.assertions(4);

		expect(isInert('skills/triage/SKILL.md')).toBe(true);
		expect(isInert('skills/triage/notes.MD')).toBe(false);
		expect(isInert('skills/triage/scripts/run.sh')).toBe(false);
		expect(isInert('skills/triage/labels.json')).toBe(false);
	});
});
