import { DatabaseSync } from 'node:sqlite';

import { assert, expect, test } from 'vitest';

import { judgeDatabases } from './index.ts';

test('no database Tools are offered without a nonblank definition', () => {
	expect.assertions(1);
	const databases = judgeDatabases({
		ddl: { blank: '' },
		world: [{ server: { id: 'empty' } }, { server: { id: 'blank' } }],
		open() {
			throw new TypeError('Unexpected connection.');
		},
	});
	expect(databases).toBeUndefined();
});

test('definitions include authored comments without opening a database', () => {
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
		open() {
			throw new TypeError('Unexpected connection.');
		},
	});
	assert(typeof databases !== 'undefined');
	const library = databases.get('library');
	const notes = databases.get('notes');
	expect(library?.definition).toStrictEqual([ddl, sql]);
	expect(notes?.definition).toStrictEqual([sql]);
	expect(databases.has('blank')).toBe(false);
});

test('the Judge can aggregate rows but cannot modify state or reach another database', () => {
	expect.assertions(8);
	const schema = 'CREATE TABLE items (id INTEGER); INSERT INTO items VALUES (1);';
	const databases = judgeDatabases({
		ddl: {},
		world: [{ server: { id: 'inventory', sql: schema } }],
		open(_, options) {
			const database = new DatabaseSync(':memory:', options);
			database.exec(schema);
			return database;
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
	for (const sql of denied) expect(() => inventory.query(sql)).toThrow(Error);

	const sql = "SELECT count(*) AS n, 9007199254740993 AS n, x'AB' AS payload FROM items";
	expect(inventory.query(sql)).toBe(
		JSON.stringify({
			columns: ['n', 'n', 'payload'],
			rows: [[1, '9007199254740993', { hex: 'ab' }]],
		}),
	);
});
