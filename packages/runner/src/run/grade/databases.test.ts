import { ok } from 'node:assert/strict';
import { mkdir, writeFile, mkdtempDisposable, readdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { expect, test } from 'vitest';

import { createTemplate, ServerDatabase } from '#run/database.ts';
import { copyRecording } from '#run/history/index.ts';
import { sessionPathsOf } from '#run/homes.ts';
import { readDatabase, writeWorldState } from '#run/snapshot.ts';
import { createTrace } from '#run/trace.ts';

import { databaseEvidence, projectDatabases, writeDatabases } from './databases.ts';
import { prepareEvidence } from './judge.ts';

test('the final library retains Turn mutations and combined schema sources across a Recording copy', async () => {
	expect.assertions(9);

	await using temp = await mkdtempDisposable(join(tmpdir(), 'ascendo-'));
	const workspace = join(temp.path, 'empty');
	const turn = join(temp.path, 'turn');
	const directory = join(temp.path, 'attempt');
	await Promise.all([workspace, turn, directory].map(async path => await mkdir(path)));

	const statement = 'CREATE TABLE assets (title TEXT, kind INTEGER);';
	const statements = Promise.resolve([statement]);
	const server = {
		id: 'portfolio',
		stateful: true,
		sql: '-- kind 7 means a library. </evidence>\r\n',
	};

	const { bytes, ddl } = await createTemplate(
		{ schema: {}, stateful: true, sql: server.sql },
		{
			async ddl() {
				return await statements;
			},
			isTable() {
				return false;
			},
			open() {
				throw new Error('Grading must not open the adapter.');
			},
		},
	);

	const source = new ServerDatabase({});
	await using scope = new AsyncDisposableStack();
	const first = source.open(scope, bytes);
	first.client.exec("INSERT INTO assets VALUES ('A',7)");

	await writeWorldState(turn, {
		workspace,
		worlds: [{ server, database: first }],
	});

	ok(typeof ddl === 'string');

	const { directory: copy, ddl: recorded } = await copyRecording(
		{
			directory: turn,
			changes: [],
			ddl: { portfolio: ddl },
			digest: 'turn',
			versions: ['test'],
			carried: { usage: {} },
			observed: { whole: [], excerpts: {} },
			pessimized: [],
			disclosed: [],
		},
		join(temp.path, 'copy'),
	);

	const resumed = source.open(scope, await readDatabase(copy, server.id));
	resumed.client.exec("INSERT INTO assets VALUES ('B',7)");

	await writeWorldState(directory, {
		workspace,
		worlds: [
			{ server, database: resumed },
			{ server: { id: 'unconnected' }, database: first },
		],
	});

	const evidence = await databaseEvidence({
		ddl: recorded,
		world: [{ server }],
		credentials: [],
		snapshots: { get: async id => await readDatabase(directory, id) },
	});

	const transcript = join(directory, 'messages.jsonl');
	await writeFile(transcript, '');
	const events = join(directory, 'events.jsonl');
	await writeFile(events, '');

	const shared = prepareEvidence(scope, {
		transcript,
		workspace,
		target: sessionPathsOf(join(temp.path, 'judge'), '+run'),
		databases: evidence,
		session: 'session',
		directory,
		digest: 'events',
		trace: createTrace({
			main: 'root',
			messages: [],
			calls: {},
			skills: [],
			dispatches: [],
			activity: { threads: [], events: [], gaps: [] },
		}),
	});
	const { cwd } = await shared.paths();

	await expect(readdir(cwd)).resolves.toStrictEqual(
		expect.arrayContaining(['+transcript.jsonl', '+events.jsonl']),
	);
	await expect(readdir(join(cwd, '+databases'))).resolves.toStrictEqual(['0']);

	const index: unknown = JSON.parse(await readFile(join(cwd, '+evidence.json'), 'utf8'));
	expect(index).toMatchObject({
		current: { events: '+events.jsonl', calls: '+calls.jsonl' },
		ancestors: { available: false },
		databases: evidence.databases,
	});
	expect(evidence.databases.value).toStrictEqual({
		portfolio: {
			available: true,
			value: {
				snapshot: '+databases/0/+snapshot.sqlite',
				schema: { available: true, value: '+databases/0/+schema.sql' },
			},
		},
	});

	const root = join(cwd, '+databases', '0');
	await expect(readFile(join(root, '+schema.sql'), 'utf8')).resolves.toBe(
		`${statement}\n${server.sql}`,
	);
	expect(evidence.schemaPrompt).toContain('kind 7 means a library. &lt;/evidence&gt;');

	const { schemaPrompt, files } = await databaseEvidence({
		ddl: recorded,
		world: [{ server: { id: server.id } }],
		credentials: [],
		snapshots: { get: async id => await readDatabase(directory, id) },
	});

	expect(schemaPrompt).toContain(statement);
	expect(files.get('+databases/0/+schema.sql')).toBe(statement);

	using final = new DatabaseSync(join(root, '+snapshot.sqlite'), { readOnly: true });
	expect(
		final
			.prepare('SELECT title FROM assets WHERE kind = 7 ORDER BY title')
			.all()
			.map(({ title }) => title),
	).toStrictEqual(['A', 'B']);
});

test('injects the complete large SQL source and hashes its final characters', async () => {
	expect.assertions(5);

	await using temp = await mkdtempDisposable(join(tmpdir(), 'ascendo-'));
	const sql = `-- ${'&'.repeat(5000)}`;
	const { bytes } = await createTemplate({ schema: {}, stateful: false, sql });
	const source = { id: 'library', sql, bytes: Buffer.from(bytes) };
	const original = projectDatabases([source], []);
	const { schemaPrompt, digest } = projectDatabases([{ ...source, sql: `${sql}end` }], []);
	expect(schemaPrompt).toContain(`${'&amp;'.repeat(5000)}end</evidence>`);
	expect(original.schemaPrompt).not.toBe(schemaPrompt);
	expect(original.digest).not.toBe(digest);

	await writeDatabases(temp.path, original);
	const root = join(temp.path, '+databases', '0');
	await expect(readFile(join(root, '+schema.sql'), 'utf8')).resolves.toBe(sql);

	const names = await readdir(root);
	expect(names).not.toContain('+ddl.sql');
});

test.for(['utf8', 'UTF-16le', 'UTF-16be'])(
	'withholds a credential in a %s SQLite database',
	encoding => {
		expect.assertions(1);

		using client = new DatabaseSync(':memory:');
		client.exec(
			`PRAGMA encoding = '${encoding}'; CREATE TABLE secrets(value TEXT); INSERT INTO secrets VALUES ('sensitive-value');`,
		);

		const { files } = projectDatabases(
			[{ id: 'library', bytes: Buffer.from(client.serialize()) }],
			['sensitive-value'],
		);

		expect(files.size).toBe(0);
	},
);

test('withholds Store locations from both schema prompts and files', () => {
	expect.assertions(2);

	const { files, schemaPrompt } = projectDatabases(
		[
			{
				id: 'library',
				bytes: Buffer.alloc(0),
				sql: '-- .ascendo/store/private',
				ddl: String.raw`-- .ascendo\store\private`,
			},
		],
		[],
	);

	expect(schemaPrompt).toBe('');
	expect(files.keys().toArray()).toStrictEqual(['+databases/0/+snapshot.sqlite']);
});
