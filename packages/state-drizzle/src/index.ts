import type { DatabaseAdapter } from '@ascendo/core/database';
import { generateDrizzleJson, generateMigration } from 'drizzle-kit/payload/sqlite';
import { is, type InferInsertModel } from 'drizzle-orm';
import { drizzle, type NodeSQLiteDatabase } from 'drizzle-orm/node-sqlite';
import { SQLiteTable } from 'drizzle-orm/sqlite-core';
import type { ConditionalKeys } from 'type-fest';

/** The rows of a world for the tables of one `+schema.ts`, keyed by the export name of each table. */
export type Rows<Schema> = {
	readonly [K in ConditionalKeys<Schema, SQLiteTable>]?: Schema[K] extends infer Table extends
		SQLiteTable
		? readonly InferInsertModel<Table>[]
		: never;
};

/** Drizzle ORM on `node:sqlite`: the tables of `+schema.ts` and a Drizzle `db` for Suite callbacks. */
// oxlint-disable-next-line slopstopper/prefer-switch-lookup -- Suite configuration requires the complete database adapter.
export const DRIZZLE = {
	id: 'drizzle',
	async ddl(schema) {
		const [empty, current] = await Promise.all([
			generateDrizzleJson({}),
			generateDrizzleJson(schema),
		]);
		return await generateMigration(empty, current);
	},
	isTable,
	open(client, schema) {
		const handle = drizzle({ client });
		return {
			handle,
			insert(name, rows) {
				// Discovery resolved every table name of a world against `isTable`.
				const table = schema[name];
				if (!is(table, SQLiteTable)) throw new TypeError(`\`${name}\` is not a table.`);
				handle.insert(table).values(rows).run();
			},
		};
	},
} satisfies DatabaseAdapter<NodeSQLiteDatabase, never>;

function isTable(value: unknown) {
	return is(value, SQLiteTable);
}
