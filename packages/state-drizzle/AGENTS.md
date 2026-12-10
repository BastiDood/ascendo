# `@ascendo/state-drizzle`

This package is the database adapter of the Fake Servers for Drizzle ORM on `node:sqlite`. It gives core the DDL of `+schema.ts`, inserts the rows of a World, and wraps a database for user code. Core owns the lifecycle of every database. Read the [package architecture](./ARCHITECTURE.md) before you change the adapter contract.

- Scope the commits of this package as `states/drizzle`.
