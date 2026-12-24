import type { DatabaseSync } from 'node:sqlite';

import { z } from 'zod';

import type { AdapterSettings } from '#contract/config.ts';

export type Row = z.infer<typeof Row>;
/** A row of a world keyed by the property names of its table, which only the adapter can check. */
export const Row = z.record(z.string(), z.unknown());

export type SchemaModule = z.infer<typeof SchemaModule>;
/** The exports of `+schema.ts`. Any export is allowed because a schema module can also export views, relations, and helpers. */
export const SchemaModule = z.record(z.string(), z.unknown());

/** A database of one session, which the adapter wraps for user code. */
export interface OpenDatabase<Handle> {
	/** The `db` that Tools, Resource readers, and Graders receive. */
	readonly handle: Handle;
	/** Inserts the rows of a world into the table that `+schema.ts` exports as `table`. */
	readonly insert: (table: string, rows: readonly Row[]) => void;
}

/**
 * The schema layer of the fake servers, such as `DRIZZLE` from `@ascendo/state-drizzle`. Ascendo owns each
 * SQLite database: it creates, seeds, snapshots, and restores it. The adapter only reads
 * `+schema.ts` and wraps the database for user code.
 */
export interface DatabaseAdapter<Handle, Settings extends AdapterSettings> {
	/** The stable identity of the adapter in the digests of each Fake Server. */
	readonly id: string;
	/** The effective settings that affect the database. Omission means no settings. */
	readonly settings?: Settings;
	/** The statements that create the tables of `+schema.ts`, which run before `+schema.sql`. */
	readonly ddl: (schema: SchemaModule) => Promise<readonly string[]>;
	/** A world can seed only a table, not a view or another export. */
	readonly isTable: (value: unknown) => boolean;
	readonly open: (client: DatabaseSync, schema: SchemaModule) => OpenDatabase<Handle>;
}

/** The Runner passes each handle through to Suite code without using its adapter-specific methods. */
export type DatabaseProvider = DatabaseAdapter<unknown, AdapterSettings>;
