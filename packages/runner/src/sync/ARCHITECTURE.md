# Sync

This subsystem writes the files that `asc sync` generates.

## Generated Types

TypeScript cannot read the file system. The sync operation writes the declaration of the Fake Servers to `.ascendo/+local/+types/`. It augments the registry of servers in `@ascendo/core` with the schema module and the Tool modules of each Fake Server. The World, the Grader context, and the presets get their types from it. The declaration also references the default export of `+config.ts`. Its `database` determines the type of `db` for Tool handlers, Resource readers, and Graders. Omitting the adapter selects raw SQLite. Without the generated declaration, TypeScript cannot infer a database handle. A change to the adapter needs no new sync.

- The generator does not use the TypeScript API. It lists the server directories and their files. It writes `typeof import(...)` references.
- The generator uses the subpath imports of `package.json` for the specifiers when an entry covers the file. Otherwise, it uses relative paths. The output is inside the project root. TypeScript therefore resolves its subpath imports against the project `package.json`.
- The project `tsconfig.json` must include `.ascendo/+local/+types/**/*.d.ts`.
- The types are not committed. `asc sync` rebuilds them in milliseconds.
- The sync operation fails when the Suite is not a directory.
- Each sync replaces the generated declaration atomically. If two syncs overlap, the last replacement wins.
- It also writes two files for Git. Every sync rewrites them. The author does not edit them.
  - `.ascendo/.gitignore` follows from `--share`.
  - `.ascendo/.gitattributes` keeps Git from changing line endings in the cache. It also marks the cache as generated. GitHub then collapses it in a diff.
