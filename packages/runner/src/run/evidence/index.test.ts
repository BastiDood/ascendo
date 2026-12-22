import { join } from 'node:path';

import type { TraceEvent } from '@ascendo/core';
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
const SOURCE = { position: { source: { kind: 'log' }, line: 0, block: 0 } } as const;

test('a grader gets the full path of every inline file', () => {
	expect.assertions(2);

	const seen = { ...SOURCE, kind: 'content', role: 'user', content: BLOB } satisfies TraceEvent;
	const text = { type: 'text', text: 'done' } as const;
	const completion = {
		...SOURCE,
		kind: 'completion',
		toolUseId: 'call',
		output: [text, BLOB],
	} satisfies TraceEvent;

	expect(locateBlobs('evidence', seen)).toMatchObject({ content: LOCATED });
	expect(locateBlobs('evidence', completion)).toMatchObject({ output: [text, LOCATED] });
});
