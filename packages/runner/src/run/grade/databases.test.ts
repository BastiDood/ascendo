import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { create } from 'node:vfs';

import { expect, test } from 'vitest';

import { createTemplate, ServerDatabase } from '#run/database.ts';
import { readDatabase } from '#run/snapshot.ts';

import { databaseEvidence, projectDatabases, writeDatabases } from './databases.ts';

test('the Judge snapshot retains mutations from the Turn and the resumed Attempt', async () => {
	expect.assertions(4);

	using fs = create();
	const volume = fs.mount();
	const turn = join(volume, 'turn');
	const attempt = join(volume, 'attempt');
	await Promise.all([mkdir(turn), mkdir(attempt)]);

	const ddl = 'CREATE TABLE assets (title TEXT);';
	const { bytes } = await createTemplate({ schema: {}, stateful: false, sql: ddl });
	const source = new ServerDatabase({});
	using scope = new DisposableStack();
	const { client: first } = source.open(scope, bytes);
	first.exec("INSERT INTO assets VALUES ('A')");
	const original = Buffer.from(first.serialize());
	await writeFile(join(turn, 'library.db'), original);

	const server = { id: 'library' };
	const { client: resumed } = source.open(scope, await readDatabase(turn, server.id));
	resumed.exec("INSERT INTO assets VALUES ('B')");
	await Promise.all([
		writeFile(join(attempt, 'library.db'), Buffer.from(resumed.serialize())),
		writeFile(join(attempt, 'unconnected.db'), original),
	]);

	const evidence = await databaseEvidence({
		ddl: { library: ddl },
		world: [{ server }],
		snapshots: { get: async id => await readDatabase(attempt, id) },
	});
	const judge = join(volume, 'judge');
	await writeDatabases(judge, evidence);

	expect(evidence.databases.value).toStrictEqual({
		library: {
			snapshot: '+databases/0/+snapshot.sqlite',
			schema: { available: true, value: '+databases/0/+schema.sql' },
		},
	});
	await expect(readdir(join(judge, '+databases'))).resolves.toStrictEqual(['0']);
	const root = join(judge, '+databases', '0');
	await expect(readFile(join(root, '+schema.sql'), 'utf8')).resolves.toBe(ddl);

	const snapshot = await readFile(join(root, '+snapshot.sqlite'));
	const { client } = source.open(scope, snapshot, 'read-only');
	const rows = client.prepare('SELECT title FROM assets ORDER BY title').all();
	expect(rows.map(({ title }) => title)).toStrictEqual(['A', 'B']);
});

test('the Judge receives the complete escaped schema and a single unescaped SQL file', async () => {
	expect.assertions(3);

	using fs = create();
	const volume = fs.mount();
	const ddl = 'CREATE TABLE assets (title TEXT);';
	const sql = `-- ${'&'.repeat(5000)}end`;
	const evidence = projectDatabases([{ id: 'library', ddl, sql, bytes: Buffer.alloc(0) }]);
	await writeDatabases(volume, evidence);

	const root = join(volume, '+databases', '0');
	const names = await readdir(root);
	expect(names.sort()).toStrictEqual(['+schema.sql', '+snapshot.sqlite']);
	await expect(readFile(join(root, '+schema.sql'), 'utf8')).resolves.toBe(`${ddl}\n${sql}`);
	expect(evidence.schemaPrompt).toContain(`${ddl}&#10;-- ${'&amp;'.repeat(5000)}end</evidence>`);
});
