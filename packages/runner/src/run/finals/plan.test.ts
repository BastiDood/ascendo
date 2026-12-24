import { expect, test } from 'vitest';

import { planWorkspace } from './plan.ts';

test('a file replaces a directory with empty descendants while another becomes a directory', () => {
	expect.assertions(2);
	const start = {
		directory: 'origin',
		files: ['a/old.md', 'b', 'keep', 'edit'],
		directories: ['a', 'a/empty', 'kept'],
	};
	const { files, directories } = planWorkspace(
		'stored',
		[
			{ path: 'a', status: 'created' },
			{ path: 'a/old.md', status: 'deleted' },
			{ path: 'b', status: 'deleted' },
			{ path: 'b/new.md', status: 'created' },
			{ path: 'edit', status: 'modified' },
		],
		start,
	);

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
		planWorkspace('stored', [{ path: '../../outside.md', status: 'deleted' }]),
	).toThrow('outside the workspace');
});
