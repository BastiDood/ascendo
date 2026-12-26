import { expect, test } from 'vitest';

import { hasGitFile, writtenPaths } from './written.ts';

test.for(['.gitignore', 'docs/.gitattributes', 'nested/.git/config'])(
	'finds the Git file in `%s`',
	path => {
		expect.assertions(1);
		expect(hasGitFile(['README.md', path])).toBe(true);
	},
);

test('ignores names that only resemble a Git file', () => {
	expect.assertions(1);
	expect(hasGitFile(['.github/ci.yml', 'docs/a.gitignore', 'git/HEAD'])).toBe(false);
});

test('a deleted file is no written one', () => {
	expect.assertions(1);
	const written = writtenPaths([
		{ path: '.gitignore', status: 'deleted' },
		{ path: 'new.md', status: 'created' },
		{ path: 'old.md', status: 'modified' },
	]);
	expect(written).toStrictEqual(['new.md', 'old.md']);
});
