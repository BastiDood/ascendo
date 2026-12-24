import { describe, expect, test } from 'vitest';

import { error, file, link, structured } from './context.ts';
import { parseToolResult } from './parse.ts';

describe(parseToolResult, () => {
	test('keeps what the context helpers build', () => {
		expect.assertions(3);

		const blocks = [
			file('/run/notes.md'),
			link({
				uri: 'https://acme.test/4820',
				name: '4820',
				annotations: { lastModified: '2026-12-09T17:20:52+01:00' },
			}),
		];

		const result = structured({ id: 4820 });
		const failure = error('Issue 4820 not found.');

		expect(parseToolResult(blocks)).toStrictEqual(blocks);
		expect(parseToolResult(result)).toStrictEqual(result);
		expect(parseToolResult(failure)).toStrictEqual(failure);
	});

	test.for([
		['nothing', null],
		['a number', 4820],
		['a block without its tag', { type: 'text', text: 'Issue 4820' }],
		['a structured value that is no object', structured([4820])],
		['a string among blocks', [file('/run/notes.md'), 'Issue 4820']],
		[
			'a modification time that is no ISO date and time',
			link({
				uri: 'https://acme.test/4820',
				name: '4820',
				annotations: { lastModified: 'today' },
			}),
		],
	] as const)('rejects %s', ([, value]) => {
		expect.assertions(1);

		expect(() => parseToolResult(value)).toThrow(
			'The tool handler returned an invalid result.',
		);
	});
});
