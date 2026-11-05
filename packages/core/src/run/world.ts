import { DatabaseSync } from 'node:sqlite';

import { generateDrizzleJson, generateMigration } from 'drizzle-kit/payload/sqlite';
import { is } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-sqlite';
import { SQLiteTable } from 'drizzle-orm/sqlite-core';

import type { Rows, SchemaModule } from './parse.ts';

export class NotATableError extends TypeError {
	override readonly name = 'NotATableError';
	readonly table: string;

	constructor(table: string) {
		super(`+schema.ts exports no table named ${table}.`);
		this.table = table;
	}
}

/** Each run deserializes a copy of this template, so that the DDL is generated once per server, not once per run. */
export async function createTemplate(schema: SchemaModule, search: string) {
	const [empty, current] = await Promise.all([
		generateDrizzleJson({}),
		generateDrizzleJson(schema),
	]);
	const statements = await generateMigration(empty, current);

	const database = new DatabaseSync(':memory:');
	try {
		for (const statement of statements) database.exec(statement);
		database.exec(search);
		return database.serialize();
	} finally {
		database.close();
	}
}

export function openDatabase(template: Uint8Array, schema: SchemaModule, rows: Rows) {
	const client = new DatabaseSync(':memory:');
	client.deserialize(template);

	const db = drizzle({ client });
	for (const [name, values] of Object.entries(rows)) {
		const table = schema[name];
		if (!is(table, SQLiteTable)) throw new NotATableError(name);
		// Drizzle rejects an insert without values.
		if (values.length > 0) db.insert(table).values(values).run();
	}

	return db;
}
