import type { Database } from '@ascendo/core';
import type { DatabaseAdapter } from '@ascendo/core/adapter';
import { generateDrizzleJson, generateMigration } from 'drizzle-kit/payload/sqlite';
import { is, type InferInsertModel } from 'drizzle-orm';
import { drizzle, type NodeSQLiteDatabase } from 'drizzle-orm/node-sqlite';
import { SQLiteTable } from 'drizzle-orm/sqlite-core';
import type { ConditionalKeys } from 'type-fest';

declare module '@ascendo/core' {
	interface Register {
		readonly database: NodeSQLiteDatabase;
	}
}

/** The rows of a world for the tables of one `+schema.ts`, keyed by the export name of each table. */
export type Rows<Schema> = {
	readonly [K in ConditionalKeys<Schema, SQLiteTable>]?: Schema[K] extends infer Table extends
		SQLiteTable
		? readonly InferInsertModel<Table>[]
		: never;
};

/** Drizzle ORM v1 on `node:sqlite`: the tables of `+schema.ts` and a Drizzle `db` for tool handlers and graders. */
export const DRIZZLE = {
	async ddl(schema) {
		const [empty, current] = await Promise.all([
			generateDrizzleJson({}),
			generateDrizzleJson(schema),
		]);
		return await generateMigration(empty, current);
	},
	isTable,
	open(client, schema) {
		const db = drizzle({ client });
		return {
			// The registration above gives user code this type.
			handle: db satisfies Database,
			insert(name, rows) {
				// Discovery resolved every table name of a world against `isTable`.
				const table = schema[name];
				if (!is(table, SQLiteTable)) throw new TypeError(`${name} is not a table.`);
				db.insert(table).values(rows).run();
			},
		};
	},
} satisfies DatabaseAdapter;

function isTable(value: unknown) {
	return is(value, SQLiteTable);
}
