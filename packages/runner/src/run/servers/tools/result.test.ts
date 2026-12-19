import { CONTENT_TAG, STRUCTURED_TAG } from '@ascendo/core/harness';
import { describe, expect, test } from 'vitest';

import { error, link } from './context.ts';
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

	test('preserves a single text block as a block list', () => {
		expect.assertions(1);

		const { recorded } = convertResult([{ [CONTENT_TAG]: true, type: 'text', text: 'Issue' }]);

		expect(recorded).toStrictEqual({
			type: 'blocks',
			content: [{ type: 'text', text: 'Issue' }],
		});
	});

	test('keeps a resource link distinct from an empty text answer', () => {
		expect.assertions(1);

		const block = { uri: 'docs://item', name: 'item' };
		const { recorded } = convertResult([link(block)]);

		expect(recorded).toStrictEqual({
			type: 'blocks',
			content: [{ type: 'resource_link', ...block }],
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
