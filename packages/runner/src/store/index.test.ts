import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { create } from 'node:vfs';

import { expect, test } from 'vitest';

import { cacheDirectory } from '#artifacts.ts';

import { OpenChains } from './chains.ts';
import { Directories } from './directories.ts';
import { Store } from './index.ts';

test('failed publication rolls back private parts and preserves the existing destination', async () => {
	expect.assertions(3);
	using fs = create();
	const root = fs.mount();
	const store = new Store(root, 'test');
	using chains = chainsIn(root, store, ['chain']);
	let destination = '';
	const publication = chains.add(0, async ({ id, resume }) => {
		destination = join(cacheDirectory(root), 'test', 'chain', id);
		await mkdir(destination, { recursive: true });
		await writeFile(join(destination, 'existing'), 'kept');
		await mkdir(resume);
		return {
			hasGitFile: true,
			resumable: true,
			session: {
				startedAt: 'start',
				version: '1',
				session: { errors: [] },
				triggers: [],
				state: {},
				observed: {},
				pessimized: [],
				disclosed: [],
			},
		};
	});

	await expect(publication).rejects.toMatchObject({ code: 'ENOTEMPTY', syscall: 'rename' });
	await expect(store.listOrphans()).resolves.toStrictEqual([destination]);
	await expect(readFile(join(destination, 'existing'), 'utf8')).resolves.toBe('kept');
});

test('a cleanup of orphans keeps the records of Blocked Attempts', async () => {
	expect.assertions(3);

	using fs = create();
	const root = fs.mount();
	const store = new Store(root, 'test');
	const record = { session: 'ask', state: { 'probe:*': 'digest' }, scores: ['grader'] };
	// Two machines can record the same Attempt.
	using chains = chainsIn(root, store, ['first', 'last']);
	await chains.block(1, record);
	await chains.block(1, record);
	await expect(store.readBlocked('last')).resolves.toStrictEqual([record]);
	await expect(store.listOrphans()).resolves.toStrictEqual([]);
	await expect(store.readBlocked('first')).resolves.toStrictEqual([]);
});

test('nothing writes to a conversation after the release of its lock', async () => {
	expect.assertions(2);

	using fs = create();
	const root = fs.mount();
	const store = new Store(root, 'test');
	const chains = chainsIn(root, store, ['chain']);
	chains[Symbol.dispose]();
	await expect(chains.block(0, { session: 'ask', state: {}, scores: [] })).rejects.toThrow(
		'The lock of the conversation is released.',
	);
	await expect(store.readBlocked('chain')).resolves.toStrictEqual([]);
});

/** The lock is a SQLite database. It cannot lie on a virtual volume. */
function chainsIn(root: string, store: Store, keys: readonly string[]) {
	return new OpenChains(store, new Directories(root, 'test'), keys, new DisposableStack());
}
