import { mkdir, mkdtempDisposable, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { assert, expect, test } from 'vitest';

import { createTemplate, ServerDatabase } from '#database/index.ts';

import { SessionDatabases } from './databases.ts';

const SQLITE_READONLY = 8;

test('checks share read-only handles to the stored files in the order of the Server Set', async () => {
	expect.assertions(6);

	// SQLite opens the file itself. A virtual file system cannot hold it.
	await using temporary = await mkdtempDisposable(join(tmpdir(), 'ascendo-'));
	// The path needs escapes in a URI and passes the limit of 260 characters on Windows.
	const directory = join(temporary.path, `#1% ${'deep'.repeat(60)}`);
	await mkdir(directory);
	const { bytes } = await createTemplate({ sql: 'CREATE TABLE items (id INTEGER)' });
	const world = ['accounts', 'orders', 'billing'].map(id => ({
		server: {
			id,
			database: new ServerDatabase(),
			schema: new Map<string, unknown>(),
			tools: [],
			listing: [],
			digest: '',
			full: '',
			external: [],
			handlers: new Map<string, string>(),
		},
		inserts: [],
		tools: [],
	}));
	await Promise.all(
		world.map(async ({ server: { id } }) => {
			await writeFile(join(directory, `${id}.db`), bytes);
		}),
	);

	let client: DatabaseSync;
	{
		using databases = new SessionDatabases(directory, world);
		databases.load('billing');
		const billing = databases.handles.get('billing');
		assert.instanceOf(billing, DatabaseSync);
		client = billing;

		databases.load();
		expect(databases.handles.keys().toArray()).toStrictEqual(['accounts', 'orders', 'billing']);
		expect(databases.handles.get('billing')).toBe(billing);
		expect(() => {
			billing.exec('INSERT INTO items VALUES (1)');
		}).toThrow(expect.objectContaining({ code: 'ERR_SQLITE_ERROR', errcode: SQLITE_READONLY }));
		expect(() => {
			billing.exec('CREATE TEMP TABLE scratch (id INTEGER)');
		}).toThrow(expect.objectContaining({ code: 'ERR_SQLITE_ERROR', errcode: SQLITE_READONLY }));
		expect(() => {
			databases.load('unknown');
		}).toThrow(
			expect.objectContaining({ name: 'UnknownGraderDatabaseError', server: 'unknown' }),
		);
	}
	expect(client.isOpen).toBe(false);
});
