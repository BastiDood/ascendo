# Drizzle Database Adapter

This package is the database adapter of the Fake Servers for Drizzle ORM on `node:sqlite`. `+config.ts` passes it as `database`. The Runner creates, seeds, snapshots, and restores every database. The adapter reads `+schema.ts`, inserts the rows of a World, and wraps a database for user code.

## Contract

- The adapter has the ID `drizzle` and takes no settings.
- `+schema.ts` of a Fake Server defines its Drizzle tables. Table names have no prefix.
- The adapter gives the Runner the DDL of `+schema.ts`. It takes the DDL from the migration generator of `drizzle-kit` for an empty schema and the current one. The Runner executes it once per Fake Server to build the template database.
- For each table that `+schema.ts` exports, the adapter gives the Runner an operation that inserts rows into a database of the Runner. It gives none for a view or another export. Discovery looks up this operation for each table that a World names.
- `db` in a Tool handler, Resource reader, or Grader is a Drizzle database. Tool handlers use the live Session database. Resource readers and Graders use read-only copies. The generated Suite types infer the Drizzle database from `+config.ts`.
- `asc sync` types the rows of each World from the tables.

## Virtual Tables

Drizzle has no support for virtual tables. `+schema.sql` holds the statements that Drizzle cannot define, such as FTS5 and `vec0` virtual tables and triggers. The Runner executes it after the DDL of `+schema.ts`.

## Sources

- [drizzle-team/drizzle-orm#2046](https://github.com/drizzle-team/drizzle-orm/issues/2046): Drizzle has no virtual table support.
