# Fake Servers

A single schema template per Fake Server can serve every Session. Only the database carries mutable state across calls. Modules and imports must be free of side effects at load time. Given the same arguments and starting state, handlers and readers must produce the same result and database changes. Otherwise concurrent Sessions can influence each other and a resumed Session cannot reproduce the state it continues.

## Databases

An adapter supplies the DDL of `+schema.ts` and inserts World rows. Without one, `db` is raw SQLite and neither `+schema.ts` nor seeded rows are available. Optional `+schema.sql` follows generated DDL. It can supply virtual tables, triggers, and comments explaining values to Judges. Store the original definitions with Evidence. Recreating them during grading could describe a different database.

The live database allows data changes, transactions, savepoints, and the FTS5 data version check. It forbids schema changes and attachments. SQL policy enters both handler and Fake Server digests. The Suite decides how to interpret search text. Automatic FTS5 escaping would change Tool semantics.

Templates take milliseconds to build and microseconds to copy. A persistent template cache would need evidence that rebuilding matters. Live server forwarding, model-backed handlers, and faults selected by argument values are outside the current design.

## Tools

Each `+servers/<server>/<tool>/` separates the advertised `+tool.ts` from private `+handler.ts`. Importing a handler from the manifest would turn implementation edits into catalog edits. The directory supplies `name`. The manifest supplies `description`, `input`, and optional `output`. Schemas support Standard Schema and Standard JSON Schema and advertise objects.

Optional `title`, `annotations`, `icons`, and `_meta` survive advertisement. Unknown annotation and icon keys fail discovery. Metadata values must be JSON. These fields can affect tool selection and permissions. Fake Servers do not support MCP tasks or `execution`.

Dispatch order numbers each Tool's calls from one per Session even when completion order differs. Faults precede validation. Evidence preserves the original arguments. A returned Tool error is evidence of behavior. A thrown exception or invalid result breaks the evaluation. Treating either as a Tool error would ask the agent to work around a broken Suite.

The [MCP result contract](https://modelcontextprotocol.io/specification/2026-07-28/server/tools) distinguishes text, structured values, file content, and resource links. A string stays one text block. Structured results must satisfy the declared output schema and supply both `structuredContent` and serialized text. A plain object is ambiguous between a row and a block. File references resolve when the Tool answers. Block order survives grading.

## Resources

`+resources.ts` can supply fixed `resources`, ordered `templates`, and a fallback `read`. Exact URI wins. Each template combines a scheme and authority in `baseUri` with a slash-prefixed `template`. Literal segments need URL encoding. Required path arguments and declared query names determine `params` and `search`. The query name `__proto__` is reserved. Advertised templates must be unique.

The first valid path and query wins. Reject undeclared names before a decoder can discard them. An invalid query can fall through to another template. A claimed path cannot fall through to the catalog reader. A selected reader returning `undefined` establishes absence. Otherwise it returns `text` or a base64 `blob` with optional `mimeType` and `_meta`. The template supplies a missing MIME type.

A reader that needs `db` gets a stable read-only snapshot for that read. It can see earlier Tool changes without mutating them. A URI alone cannot identify private reader inputs. Selective invalidation would need observations of catalog access and all such inputs. Until then Resource inputs affect the entire Fake Server.
