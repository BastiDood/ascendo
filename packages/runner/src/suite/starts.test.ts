import { mkdir, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { create } from 'node:vfs';

import { assert, expect, test } from 'vitest';

import { ModuleGraph } from '#sources/modules.ts';

import { caseOf } from './discover/cases/case.fixture.ts';
import { digestStarts } from './starts.ts';

test('the start covers the world and each file that a link of the Workspace reaches', async () => {
	expect.assertions(4);

	using fs = create();
	const root = fs.mount();
	const directory = join(root, 'refund');
	const workspace = join(directory, '+workspace');
	const shared = join(root, 'shared');
	await Promise.all(
		[workspace, shared].map(async path => await mkdir(path, { recursive: true })),
	);
	const world = join(directory, '+world.ts');
	await writeFile(world, 'export default {};');
	await writeFile(join(shared, 'terms.md'), 'original');
	await symlink(join('..', '..', 'shared'), join(workspace, 'shared'), 'dir');
	const refund = Object.assign(caseOf({ directory }), { workspace });
	const modules = new ModuleGraph(root);
	const { digest, workspace: source } = await start();
	assert(typeof source !== 'undefined');
	const { directory: origin, hashes } = source;
	expect(origin).toBe(workspace);
	expect(hashes.keys().toArray()).toStrictEqual(['shared/terms.md']);

	await writeFile(join(shared, 'terms.md'), 'edited');
	const { digest: edited } = await start();
	expect(edited).not.toBe(digest);

	await writeFile(world, 'export default { docs: {} };');
	const { digest: seeded } = await start();
	expect(seeded).not.toBe(edited);

	async function start() {
		const starts = await digestStarts(modules, [refund]);
		const found = starts.get(refund);
		assert(typeof found !== 'undefined');
		return found;
	}
});
