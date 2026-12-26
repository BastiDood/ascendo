import { mkdir, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { create } from 'node:vfs';

import { expect, test } from 'vitest';

import { ModuleGraph } from '#sources/modules.ts';

import { caseOf } from './discover/cases/case.fixture.ts';
import { copyStarts, digestStarts, startOf } from './starts.ts';

test('a command that copies no Workspace finds the Sessions of one that did', async () => {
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
	const digest = await digestOf();
	const copies = await copyStarts(modules, [refund], join(root, 'copies'));
	const { digest: copied, workspace: copy } = startOf(copies, refund);
	expect(copied).toBe(digest);
	expect(copy?.hashes.keys().toArray()).toStrictEqual(['shared/terms.md']);

	await writeFile(join(shared, 'terms.md'), 'edited');
	const edited = await digestOf();
	expect(edited).not.toBe(digest);

	await writeFile(world, 'export default { docs: {} };');
	const seeded = await digestOf();
	expect(seeded).not.toBe(edited);

	async function digestOf() {
		const digests = await digestStarts(modules, [refund]);
		const { digest } = startOf(digests, refund);
		return digest;
	}
});
