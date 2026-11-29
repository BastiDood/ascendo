import type { DatabaseSync } from 'node:sqlite';

/** Augmented by the generated `.ascendo/local/types/servers.d.ts`: server stem -> schema module, rows, and tool modules. */
// oxlint-disable-next-line typescript/no-empty-object-type -- filled in by declaration merging
export interface Servers {}

/** Augmented by the database adapter of the suite, such as `@ascendo/drizzle`, with the type of its `database`. */
// oxlint-disable-next-line typescript/no-empty-object-type -- filled in by declaration merging
export interface Register {}

/** What a database adapter registers. */
interface DatabaseRegistration {
	readonly database: unknown;
}

/** The `db` that tool handlers and graders receive: the handle of the database adapter, or the SQLite database itself. */
export type Database = Register extends DatabaseRegistration
	? Extract<Register, DatabaseRegistration>['database']
	: DatabaseSync;
