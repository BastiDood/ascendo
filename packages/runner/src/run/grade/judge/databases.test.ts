import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { create } from 'node:vfs';

import { assert, expect, test } from 'vitest';

import { createTemplate, ServerDatabase } from '#run/database.ts';
import { readDatabase } from '#run/snapshot.ts';

import { judgeDatabases } from './databases.ts';

test('the Judge snapshot retains mutations from the earlier message and the one after it', async () => {
	expect.assertions(2);

	using fs = create();
	const volume = fs.mount();
	const earlier = join(volume, 'earlier');
	const attempt = join(volume, 'attempt');
	await Promise.all([mkdir(earlier), mkdir(attempt)]);

	const ddl = 'CREATE TABLE assets (title TEXT);';
	const { bytes } = await createTemplate({ schema: {}, stateful: false, sql: ddl });
	const source = new ServerDatabase({});
	using scope = new DisposableStack();
	const { client: first } = source.open(scope, bytes);
	first.exec("INSERT INTO assets VALUES ('A')");
	const original = Buffer.from(first.serialize());
	await writeFile(join(earlier, 'library.db'), original);

	const server = { id: 'library' };
	const { client: resumed } = source.open(scope, await readDatabase(earlier, server.id));
	resumed.exec("INSERT INTO assets VALUES ('B')");
	await Promise.all([
		writeFile(join(attempt, 'library.db'), Buffer.from(resumed.serialize())),
		writeFile(join(attempt, 'unconnected.db'), original),
	]);

	const databases = judgeDatabases({
		ddl: { library: ddl },
		world: [{ server }],
		snapshots: { get: async id => await readDatabase(attempt, id) },
	});
	const library = databases?.get(server.id);
	assert(typeof library !== 'undefined');
	expect(databases?.has('unconnected')).toBe(false);

	const sql = 'SELECT title FROM assets ORDER BY title';
	await expect(library.query(sql)).resolves.toBe(
		JSON.stringify({ columns: ['title'], rows: [['A'], ['B']] }),
	);
});

test('no database Tools are offered without a nonblank definition', () => {
	expect.assertions(1);
	const databases = judgeDatabases({
		ddl: { blank: '' },
		world: [{ server: { id: 'empty' } }, { server: { id: 'blank' } }],
		snapshots: {
			get() {
				throw new TypeError('Unexpected snapshot read.');
			},
		},
	});
	expect(databases).toBeUndefined();
});

test('definitions include authored comments without opening a snapshot', () => {
	expect.assertions(3);
	const ddl = 'CREATE TABLE assets (id INTEGER);';
	const sql = '-- Identifiers are local to each branch.';
	const databases = judgeDatabases({
		ddl: { library: ddl, notes: '', blank: '' },
		world: [
			{ server: { id: 'library', sql } },
			{ server: { id: 'notes', sql } },
			{ server: { id: 'blank' } },
		],
		snapshots: {
			get() {
				throw new TypeError('Unexpected snapshot read.');
			},
		},
	});
	assert(typeof databases !== 'undefined');
	const library = databases.get('library');
	const notes = databases.get('notes');
	expect(library?.definition).toStrictEqual([ddl, sql]);
	expect(notes?.definition).toStrictEqual([sql]);
	expect(databases.has('blank')).toBe(false);
});

test('the Judge can aggregate rows but cannot modify state or reach another database', async () => {
	expect.assertions(8);
	const schema = 'CREATE TABLE items (id INTEGER); INSERT INTO items VALUES (1);';
	const template = createTemplate({
		schema: {},
		stateful: false,
		sql: schema,
	});
	const databases = judgeDatabases({
		ddl: {},
		world: [{ server: { id: 'inventory', sql: schema } }],
		snapshots: {
			async get() {
				const { bytes } = await template;
				return Buffer.from(bytes);
			},
		},
	});
	const inventory = databases?.get('inventory');
	assert(typeof inventory !== 'undefined');

	const denied = [
		"ATTACH ':memory:' AS other",
		'PRAGMA database_list',
		'CREATE TEMP TABLE scratch (x)',
		'DELETE FROM items',
		'SELECT 1; SELECT 2',
		'-- no statement',
		'SELECT sqlite_version()',
	];
	await Promise.all(
		denied.values().map(async sql => {
			await expect(inventory.query(sql)).rejects.toHaveProperty('message');
		}),
	);

	const sql = "SELECT count(*) AS n, 9007199254740993 AS n, x'AB' AS payload FROM items";
	await expect(inventory.query(sql)).resolves.toBe(
		JSON.stringify({
			columns: ['n', 'n', 'payload'],
			rows: [[1, '9007199254740993', { hex: 'ab' }]],
		}),
	);
});
