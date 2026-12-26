import { join } from 'node:path';

import type { Step } from '@ascendo/core';
import { expect, test } from 'vitest';

import { scrubRecord, scrubResult } from '#run/conversation/send/capture/scrub.ts';

import { locateBlobs } from './index.ts';

const BLOB = {
	type: 'blob',
	path: '+blobs/a.png',
	mediaType: 'image/png',
	bytes: 1,
	digest: 'a',
} as const;
const LOCATED = { ...BLOB, path: join('evidence', BLOB.path) };

test('a grader gets the full path of every inline file', () => {
	expect.assertions(2);

	const order = { start: 1 };
	const seen = { order, type: 'attachment', from: 'user', file: BLOB } satisfies Step;
	expect(locateBlobs('evidence', seen)).toMatchObject({ file: LOCATED });

	const text = { type: 'text', text: 'done' } as const;
	const tool = {
		order,
		type: 'tool',
		id: 'call',
		name: 'Read',
		output: [text, BLOB],
		shown: [BLOB],
	} satisfies Step;

	expect(locateBlobs('evidence', tool)).toMatchObject({
		output: [text, LOCATED],
		shown: [LOCATED],
	});
});

test('scrubs Tool payloads without changing protocol keys or tags', () => {
	expect.assertions(4);
	expect(scrubResult({ type: 'text', text: 'type' }, scrub)).toStrictEqual({
		type: 'text',
		text: 'hidden',
	});
	expect(scrubResult({ type: 'error', text: 'text' }, scrub)).toStrictEqual({
		type: 'error',
		text: 'hidden',
	});
	expect(scrubResult({ type: 'structured', value: { type: ['text'] } }, scrub)).toStrictEqual({
		type: 'structured',
		value: { hidden: ['hidden'] },
	});
	expect(
		scrubResult({ type: 'blocks', content: [{ type: 'text', text: 'text' }] }, scrub),
	).toStrictEqual({
		type: 'blocks',
		content: [{ type: 'text', text: 'hidden' }],
	});
});

test('keeps Harness tags when a machine name occurs in the message', () => {
	expect.assertions(1);
	expect(
		scrubRecord(
			{ kind: 'content', role: 'assistant', content: { type: 'text', text: 'type' } },
			scrub,
		),
	).toStrictEqual({
		kind: 'content',
		role: 'assistant',
		content: { type: 'text', text: 'hidden' },
	});
});

function scrub(text: string) {
	return text.replaceAll('text', 'hidden').replaceAll('type', 'hidden');
}
