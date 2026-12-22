import { join } from 'node:path';

import type { Step } from '@ascendo/core';
import { expect, test } from 'vitest';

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
