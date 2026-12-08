# Drizzle Database Adapter

This package is the database adapter of the Fake Servers for Drizzle ORM on `node:sqlite`. `+config.ts` passes it as `database`. Core creates, seeds, snapshots, and restores every database. The adapter reads `+schema.ts`, inserts the rows of a World, and wraps a database for user code.

## Contract

- `+schema.ts` of a Fake Server defines its Drizzle tables. Table names have no prefix.
- The adapter gives core the DDL of `+schema.ts`. It takes the DDL from the migration generator of `drizzle-kit` for an empty schema and the current one. Core executes it once per Fake Server to build the template database.
- The adapter tells core which exports of `+schema.ts` are tables. Discovery checks the table names of each World against it.
- The adapter inserts the rows of a World into a database of core.
- `db` in a Tool handler and in a Grader is a Drizzle database over the database of core. The adapter registers its type with core.
- `asc sync` types the rows of each World from the tables.

## Virtual Tables

Drizzle has no support for virtual tables. `+schema.sql` holds the statements that Drizzle cannot define, such as FTS5 and `vec0` virtual tables and triggers. Core executes it after the DDL of `+schema.ts`. Declare each virtual table in `+schema.ts` as a view with `.existing()` to query it with Drizzle. A view takes no rows.

## Sources

- [drizzle-team/drizzle-orm#2046](https://github.com/drizzle-team/drizzle-orm/issues/2046): Drizzle has no virtual table support.
