import { expect, test } from 'vitest';

import { WorkspacePlan } from './plan.ts';

test('a file replaces a directory with empty descendants while another becomes a directory', () => {
	expect.assertions(2);
	const start = new WorkspacePlan(
		new Map(['a/old.md', 'b', 'keep', 'edit'].map(path => [path, 'origin'])),
		new Set(['a', 'a/empty', 'kept']),
	);
	const { files, directories } = start.after('stored', [
		{ path: 'a', status: 'created' },
		{ path: 'a/old.md', status: 'deleted' },
		{ path: 'b', status: 'deleted' },
		{ path: 'b/new.md', status: 'created' },
		{ path: 'edit', status: 'modified' },
	]);

	expect(directories).toStrictEqual(new Set(['b', 'kept']));
	expect(files).toStrictEqual(
		new Map([
			['a', 'stored'],
			['b/new.md', 'stored'],
			['edit', 'stored'],
			['keep', 'origin'],
		]),
	);
});

test('even a deletion must stay inside the Workspace', () => {
	expect.assertions(1);
	expect(() =>
		WorkspacePlan.EMPTY.after('stored', [{ path: '../../outside.md', status: 'deleted' }]),
	).toThrow(
		expect.objectContaining({ name: 'InvalidStoredChangeError', path: '../../outside.md' }),
	);
});
