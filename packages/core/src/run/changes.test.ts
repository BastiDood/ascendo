import { describe, expect, test } from 'vitest';

import { diffHashes } from './changes.ts';

describe('workspace changes', () => {
	test('reports created, modified, and deleted paths sorted by path', () => {
		expect.assertions(1);

		const before = new Map([
			['README.md', 'a'],
			['notes/old.md', 'b'],
			['src/app.ts', 'c'],
		]);
		const after = new Map([
			['README.md', 'a'],
			['src/app.ts', 'd'],
			['triage.md', 'e'],
		]);

		expect(diffHashes(before, after)).toStrictEqual([
			{ path: 'notes/old.md', status: 'deleted' },
			{ path: 'src/app.ts', status: 'modified' },
			{ path: 'triage.md', status: 'created' },
		]);
	});
});
