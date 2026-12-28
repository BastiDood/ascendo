# Drizzle Database Adapter

The `drizzle` adapter takes no settings. It derives DDL by comparing the authored `+schema.ts` with an empty schema. Each Fake Server starts from a fresh template. No migration history or table prefix is necessary.

Only exported tables can accept World rows. A view has no independent rows to seed. The same schema supplies the row types and the Drizzle handle for `db`. The caller retains control of whether that handle wraps a live Session database or a read-only snapshot.

[Drizzle cannot describe virtual tables](https://github.com/drizzle-team/drizzle-orm/issues/2046). Running `+schema.sql` after the generated DDL permits FTS5, `vec0`, and triggers to refer to ordinary tables without duplicating their definitions.
