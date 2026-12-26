import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { create } from 'node:vfs';

import { expect, test } from 'vitest';

import { cacheDirectory } from '#artifacts.ts';

import { Store } from './store.ts';

test('failed publication rolls back private parts and preserves the existing destination', async () => {
	expect.assertions(3);
	using fs = create();
	const root = fs.mount();
	const store = new Store(root, 'test');
	const destination = join(cacheDirectory(root), 'test', 'chain', 'run');
	await mkdir(destination, { recursive: true });
	const existing = join(destination, 'existing');
	await writeFile(existing, 'kept');

	const publication = store.add({ chain: 'chain', id: 'run' }, async ({ recording }) => {
		await mkdir(recording);
		return {
			hasGitFile: true,
			recorded: true,
			session: {
				startedAt: 'start',
				versions: ['1'],
				session: { errors: [] },
				triggers: [],
				state: {},
				observed: { whole: [], excerpts: {} },
				pessimized: [],
				disclosed: [],
			},
		};
	});

	await expect(publication).rejects.toMatchObject({ code: 'ENOTEMPTY', syscall: 'rename' });
	await expect(store.listOrphans()).resolves.toStrictEqual([destination]);
	await expect(readFile(existing, 'utf8')).resolves.toBe('kept');
});
