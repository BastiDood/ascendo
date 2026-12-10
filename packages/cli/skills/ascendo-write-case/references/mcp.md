# Fake a Server

The agent sees only what a Fake Server advertises and returns. Copy everything the model or the Agent Runtime reads from the real server. Invent only the data behind it.

1. **Name the server.** Create `evals/+servers/<server>/`. Name it exactly as your plugin does.
2. **Collect the real tool definitions.** Get the `tools/list` result of the real server. Fake every tool callable in your Cases.
3. **Define the tables.** Write `+schema.ts` for the database adapter in `+config.ts`. Put FTS5 virtual tables and triggers in `+schema.sql`.
4. **Write one file per Tool.** Name it `<tool>.ts`. Copy `description`, `title`, `annotations`, `icons`, and `_meta` from the real definition. Write `input` and `output` to match its schemas.
5. **Write each handler against `db`.** For a missing row or a rejected request, return `error(...)`. Keep no state outside `db`.
6. **Generate the types.** Run `asc sync`.
