import { DatabaseSync } from 'node:sqlite';

import { generateDrizzleJson, generateMigration } from 'drizzle-kit/payload/sqlite';
import { drizzle } from 'drizzle-orm/node-sqlite';

import type { Insert, Server } from './discover/index.ts';

/** Each run deserializes a copy of this template, so that the DDL is generated once per server, not once per run. */
export async function createTemplate({ schema, search }: Pick<Server, 'schema' | 'search'>) {
	const [empty, current] = await Promise.all([
		generateDrizzleJson({}),
		generateDrizzleJson(schema),
	]);
	const statements = await generateMigration(empty, current);

	using database = new DatabaseSync(':memory:');
	for (const statement of statements) database.exec(statement);
	if (typeof search !== 'undefined') database.exec(search);

	return database.serialize();
}

export function openDatabase(template: Uint8Array, inserts: readonly Insert[]) {
	using guard = new DisposableStack();
	const db = restoreDatabase(template);
	guard.use(db.$client);
	for (const { table, rows } of inserts) {
		// Drizzle rejects an insert without values.
		if (rows.length > 0) db.insert(table).values(rows).run();
	}

	guard.move();
	return db;
}

export function restoreDatabase(snapshot: Uint8Array) {
	const client = new DatabaseSync(':memory:');
	client.deserialize(snapshot);
	return drizzle({ client });
}

export type Database = ReturnType<typeof restoreDatabase>;
