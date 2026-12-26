import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { create } from 'node:vfs';

import { expect, test } from 'vitest';

import { SharedFiles } from './shared.ts';

test('finds only the covered files of the Plugins in the set', async () => {
	expect.assertions(1);

	using fs = create();
	const root = fs.mount();
	const plugins = ['docs', 'tracker'].map(name => ({
		name,
		root: join(root, name),
		files: ['terms.ts'],
		packages: [],
	}));
	await Promise.all(plugins.map(async ({ root }) => await mkdir(root)));
	const external = ['docs/terms.ts', 'docs/unlisted.ts', 'tracker/terms.ts', 'evals/data.ts'];

	const shared = new SharedFiles(root, plugins).of(
		external.map(file => join(root, file)),
		['docs'],
	);
	await expect(shared).resolves.toStrictEqual(['docs/terms.ts']);
});
