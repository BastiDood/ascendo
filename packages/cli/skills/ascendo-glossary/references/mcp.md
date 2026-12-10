# Fake Servers

Ascendo runs offline. Every MCP server used by your plugin gets a Fake Server that answers from its own SQLite database. Both sides of the comparison see the same Fake Servers. The Verdict therefore shows what the plugin adds on top of servers your users already have.

The agent sees only what a Fake Server advertises and returns. Wherever the model or the Agent Runtime reads something, copy the real server exactly.

## Layout

Each Fake Server lives in `+servers/<server>/`. The agent sees its Tools as `mcp__<server>__<tool>`.

- `+schema.ts`: the tables, written for the database adapter in `+config.ts` (e.g., `DRIZZLE` from `@ascendo/state-drizzle`).
- `+schema.sql`: optional SQL for what the schema cannot express (e.g., FTS5 or `vec0` virtual tables and triggers). It runs after `+schema.ts`. With `DRIZZLE`, declare each virtual table in `+schema.ts` as a view with `.existing()` to query it. A World cannot fill such a view with rows.
- `<tool>.ts`: one Tool. The file name without `.ts` is the Tool name.

Each MCP server declared by your plugin needs a Fake Server of the same name. That includes remote ones. After you add a server or a Tool, run `asc sync`. It writes the types that `+world.ts`, the Graders, and the presets use.

## Tools

A Tool file default-exports a `Tool` from `@ascendo/core`. It has metadata, `input`, an optional `output`, and a `handler`.

1. **Copy the metadata of the real server.** Copy `description`, `title`, `annotations`, `icons`, and `_meta` exactly. The Agent Runtime acts on some of these fields. Ascendo rejects unknown keys in `annotations` and `icons`.
2. **Use schemas that implement Standard Schema and Standard JSON Schema.** Zod 4.2+ and ArkType implement both. For Valibot, wrap it in `toStandardJsonSchema`. Ascendo advertises `input` as the `inputSchema` and `output` as the `outputSchema`. It validates every call and every structured result against them.
3. **Return results through the handler context.**
   - A returned string becomes one text block.
   - `structured(value)` returns `structuredContent` plus its JSON as a text block.
   - `file(specifier)` returns a file as a content block. The file extension sets the block type.
   - `error(message)` returns a Tool error that the agent sees.
   - A plain object is not a valid result.
4. **Never throw for an expected failure.** If a handler throws, the whole `asc run` stops. Return `error(...)` for a missing row or a rejected request.
5. **Keep all state in `db`.** Ascendo loads each Tool file once. All Runs share it, including Runs in parallel. A module-level variable therefore leaks from one Run into another.

## Limits

- A Fake Server offers only Tools. It has no MCP resources, prompts, or tasks.
- A handler cannot call a model.
