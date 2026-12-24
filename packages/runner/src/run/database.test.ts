import { expect, test } from 'vitest';

import { createTemplate, ServerDatabase } from './database.ts';

test('handlers can transact on declared tables but cannot change the schema', async () => {
	expect.assertions(5);
	const { bytes } = await createTemplate({
		schema: {},
		stateful: false,
		sql: 'CREATE VIRTUAL TABLE docs USING fts5(title);',
	});
	using scope = new DisposableStack();
	const source = new ServerDatabase({});
	const { client } = source.open(scope, bytes);
	client.exec("BEGIN; INSERT INTO docs VALUES ('first'); SAVEPOINT edit;");
	client.exec("UPDATE docs SET title = 'second'; RELEASE edit; COMMIT;");
	const search = client.prepare("SELECT title FROM docs WHERE docs MATCH 'second'");
	const row = search.get();
	expect(row?.title).toBe('second');

	expect(() => client.exec('CREATE TABLE extra (id INTEGER)')).toThrow('not authorized');
	expect(() => client.exec('ALTER TABLE docs RENAME TO other')).toThrow('not authorized');
	expect(() => client.exec('DROP TABLE docs')).toThrow('not authorized');
	expect(() => client.exec('DELETE FROM docs')).not.toThrow();
});
