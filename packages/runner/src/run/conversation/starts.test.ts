import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { create } from 'node:vfs';

import { assert, expect, test } from 'vitest';

import { hashWorkspace } from '#snapshots/index.ts';

import { ChangedWorkspaceError, StartStates } from './starts.ts';

test('an edit after the copy reaches no Session', async () => {
	expect.assertions(2);

	using fs = create();
	const { start, file, states } = await suiteIn(fs.mount());
	const [first, second] = await Promise.all([states.workspace(start), states.workspace(start)]);
	expect(second).toBe(first);

	await writeFile(file, 'edited');
	const copy = await states.workspace(start);
	assert(typeof copy !== 'undefined');
	await expect(readFile(join(copy.directory, 'policy.md'), 'utf8')).resolves.toBe('old');
});

test('an edit before the copy stops every Session that would start from it', async () => {
	expect.assertions(2);

	using fs = create();
	const { start, file, states } = await suiteIn(fs.mount());
	await writeFile(file, 'edited');
	await expect(states.workspace(start)).rejects.toThrow(ChangedWorkspaceError);
	await expect(states.workspace(start)).rejects.toMatchObject({ case: 'refund' });
});

async function suiteIn(root: string) {
	const directory = join(root, '+workspace');
	const file = join(directory, 'policy.md');
	await mkdir(directory);
	await writeFile(file, 'old');
	const workspace = { directory, hashes: await hashWorkspace(directory) };
	return {
		file,
		start: { id: 'refund', digest: 'start', external: [], workspace },
		states: new StartStates(join(root, 'copies')),
	};
}
