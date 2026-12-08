import type { DatabaseSync } from 'node:sqlite';

import type { Rows, SchemaModule } from '#run/discover/parse.ts';

export type { SchemaModule } from '#run/discover/parse.ts';

/** A row of a world keyed by the property names of its table, which only the adapter can check. */
export type Row = Rows[string][number];

/** A database of one session, which the adapter wraps for user code. */
export interface OpenDatabase {
	/** What tool handlers and graders receive as `db`. Ascendo only passes it to user code. */
	readonly handle: unknown;
	/** Inserts the rows of a world into the table that `+schema.ts` exports as `table`. */
	readonly insert: (table: string, rows: readonly Row[]) => void;
}

/**
 * The schema layer of the fake servers, such as `DRIZZLE` from `@ascendo/drizzle`. Ascendo owns each
 * SQLite database: it creates, seeds, snapshots, and restores it. The adapter only reads
 * `+schema.ts` and wraps the database for user code.
 */
export interface DatabaseAdapter {
	/** The statements that create the tables of `+schema.ts`, which run before `+schema.sql`. */
	readonly ddl: (schema: SchemaModule) => Promise<readonly string[]>;
	/** A world can seed only a table, not a view or another export. */
	readonly isTable: (value: unknown) => boolean;
	readonly open: (client: DatabaseSync, schema: SchemaModule) => OpenDatabase;
}
