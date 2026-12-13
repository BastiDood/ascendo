import { describe, expect, test } from 'vitest';

import { STRUCTURED_TAG } from '#contract/tags.ts';

import { error } from './context.ts';
import { convertResult } from './result.ts';

describe('tool result conversion', () => {
	test('answers a string with one text block and records it as text', () => {
		expect.assertions(1);

		const converted = convertResult('Issue 4820');

		expect(converted).toStrictEqual({
			response: { content: [{ type: 'text', text: 'Issue 4820' }] },
			recorded: { type: 'text', text: 'Issue 4820' },
		});
	});

	test('answers a structured result with structured content and its JSON text', () => {
		expect.assertions(1);

		const converted = convertResult({ [STRUCTURED_TAG]: { id: 4820 } });

		expect(converted).toStrictEqual({
			response: {
				content: [{ type: 'text', text: JSON.stringify({ id: 4820 }) }],
				structuredContent: { id: 4820 },
			},
			recorded: { type: 'structured', value: { id: 4820 } },
			structured: { id: 4820 },
		});
	});

	test('answers an error with a tool error and records its message', () => {
		expect.assertions(2);

		const { response, recorded } = convertResult(error('Issue 4820 not found.'));

		expect(response.isError).toBe(true);
		expect(recorded).toStrictEqual({ type: 'error', text: 'Issue 4820 not found.' });
	});
});
