import { describe, expect, test } from 'vitest';

import { parsePluginFile, PluginParseError, stringsIn } from './source.ts';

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

		expect([...stringsIn(value)]).toStrictEqual(['probe', './a', './b']);
	});
});
