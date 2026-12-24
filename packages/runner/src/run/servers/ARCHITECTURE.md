# Fake Servers

This subsystem turns each directory of `+servers/` into a Fake Server. It answers the Tool calls and the Resource reads of a Session.

## Databases

Each Fake Server has its own in-memory SQLite database on `node:sqlite`. The Runner creates, seeds, snapshots, and restores it. The database adapter gives the Runner the DDL of `+schema.ts`. It also inserts the rows of a World and wraps the database for user code. Without a database adapter, `db` is the raw SQLite database. Only an adapter can create the tables of `+schema.ts` and insert rows. A `+schema.ts` or a World with rows therefore fails the Invocation without one.

`+schema.sql` is optional. It holds the statements that the schema layer cannot define, such as FTS5 virtual tables and triggers. The Runner executes it after the DDL of `+schema.ts`. Use ordinary SQL comments in `+schema.sql` to document encoded values, units, and field meanings. For example, `-- kind = 7 identifies a library` explains a code that a table definition alone cannot convey. A comments-only file can accompany Drizzle tables in `+schema.ts`. The Runner retains generated statements from template creation in the `ddl` field of each Attempt and Recording. Grading reads these statements from there. It never calls the database adapter again.

The template defines the schema before any Tool runs. The live database authorizes queries, row changes, transactions, and savepoints. It also allows the data version check that FTS5 uses. It rejects schema changes and database attachments. The SQL policy contributes to each handler digest and the full Fake Server digest.

## Tools

Each public Tool directory in `+servers/<server>/` holds a manifest in `+tool.ts` and a handler in `+handler.ts`. Discovery imports both before the Runner reads the Store. Discovery follows static imports from both files. Only a call runs the handler.

- The manifest in `+tool.ts` holds `description`, `input`, and optionally `output`. The directory supplies `name`. Both schemas implement Standard Schema and Standard JSON Schema.
- Ascendo advertises the input and output as JSON object schemas. A fault takes precedence over input validation. The handler imports the Tool from `+tool.ts`. Its helper infers the parsed input and the structured result. It returns the handler unchanged. The Tool never imports its handler. Ascendo validates each structured result against the optional output schema.
- The optional fields `title`, `annotations`, `icons`, and `_meta` are the fields of the MCP tool definition. Ascendo advertises them in `tools/list` as they are. Claude Code reads the hints in `annotations` for concurrency, retries, and auto-mode permissions. It reads the `anthropic/*` keys in `_meta` for tool search and the result size limit.
- An unknown key in `annotations` or `icons` fails the Invocation. Each value in `_meta` must be JSON.
- The Fake Server does not support tasks. A Tool therefore has no `execution` field.
- A result is a text, a structured object, a Tool error, a file reference, or a resource link. A handler can also return a list of file references and links. A returned string is one text block. Ascendo does not parse it. A structured value becomes `structuredContent` and its serialized JSON as a text block. The Fake Server reads a referenced file when it answers. The file extension selects the block type: text, image, audio, or embedded resource. A plain object is no result. This prevents confusion between a content block and a row.
- Ascendo assumes stateless handlers. Violations have undefined behavior.
  - The same arguments and starting database state must produce the same result and database changes.
  - The only shared mutable state a handler may read or write is the Session database through `db`. This restriction applies to imported helpers too.
  - Tool modules and their imports must have no side effects at import time.

## Resources

An optional `+resources.ts` default-exports the Resource catalog of the Fake Server. The Harness advertises `resources/list`, `resources/templates/list`, and `resources/read` for this server.

- The `resources` map keys each fixed Resource by its exact URI. The entry holds metadata and a `text` or base64 `blob` payload. An exact URI takes precedence over every template.
- Each entry of `templates` declares its `baseUri`, literal `template`, metadata, and read callback. The base holds the scheme and authority. The template starts with a slash and accepts required named path arguments and declared query parameters. Literal path segments must be URL-encoded. The query name `__proto__` is reserved. Ascendo derives the advertised URI template and the types of `params` and `search` from it. The advertised template strings must be unique.
- Ascendo tries templates in their declaration order. The first template with valid path and query arguments handles the read. If a template matches the path but rejects the query, Ascendo tries the next template. An undeclared query name invalidates the query even if the decoder drops the name. If no template accepts a claimed path, the Resource is missing. The optional catalog-level `read` receives the original `uri` only when no fixed Resource or template claims it.
- Resource readers and their imports must be stateless. The same arguments and database snapshot must produce the same content. Loading the catalog must have no side effects.
- A reader can run synchronously or asynchronously. It returns `{ text }`, `{ blob }` with base64 data, or `undefined` for a missing Resource. It can carry `mimeType` and `_meta`. A missing result from a selected reader is final. A template reader uses its advertised MIME type if the result omits one. A thrown error or an invalid result ends the Session.
- Accessing `db` opens a read-only snapshot of the Session's Fake Server database. It sees changes by Tools and begins from the restored database when the Session continues a Recording. Each read reuses its snapshot until the reader settles. A reader can return an imported fixture without opening a snapshot.
- Discovery validates `+resources.ts` and compiles its templates once. Sessions treat shared listings and fixed Resource bodies as read-only. The Fake Server digest covers its source and static imports, which can include text and binary fixtures. Resource results computed during the Session have no separate digest. Reuse depends on the same Chain Key and Recording as the rest of the Session.
