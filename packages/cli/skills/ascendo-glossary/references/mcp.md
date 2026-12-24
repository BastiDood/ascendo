# Fake Servers

Every MCP server used by your plugin gets an offline Fake Server that answers from its own SQLite database. Both sides of the comparison see the same Fake Servers.

Use synthetic data. Built-in web tools bypass Fake Servers and can send data outside the Run. See the settings for [Claude Code](./claude-code.md#settings) and [Codex](./codex.md#settings).

For each MCP server the agent sees only what its Fake Server advertises and returns. Wherever the model or the Agent Runtime reads something, copy the real server exactly.

## Layout

Each Fake Server lives in `+servers/<server>/`. The agent sees its Tools as `mcp__<server>__<tool>`.

- `+schema.ts`: the tables, written for the database adapter in `+config.ts` (e.g., `DRIZZLE` from `@ascendo/state-drizzle`).
- `+schema.sql`: optional SQL for what the schema cannot express (e.g., FTS5 or `vec0` virtual tables and triggers). It runs after `+schema.ts`. With `DRIZZLE`, declare each virtual table in `+schema.ts` as a view with `.existing()` to query it. A World cannot fill such a view with rows. Use ordinary SQL comments in `+schema.sql` to document encoded values, units, and field meanings. For example, `-- kind = 7 identifies a library` explains a code that a table definition alone cannot convey. A comments-only file can accompany Drizzle tables in `+schema.ts`.
- `<tool>/+tool.ts` holds the advertised definition. The directory supplies the Tool name.
- `<tool>/+handler.ts` default-exports the handler.
- `+resources.ts`: an optional catalog of MCP resources and their read callback.

Each MCP server declared by your plugin needs a Fake Server of the same name. That includes remote ones. Run `asc sync` after adding, removing, or renaming a Tool or Fake Server. It generates types for `+world.ts`, Graders, and presets.

`asc sync` also infers `db` for Tool handlers, Resource readers, and Graders from `+config.ts`. Use `satisfies Config` to preserve the adapter type. Omitting `database` selects raw SQLite.

## Tools

Define the Tool in `+servers/docs/search/+tool.ts`.

```ts
import { defineTool } from '@ascendo/core';
import { z } from 'zod';

export default defineTool({
	description: 'Look up a document by title.',
	input: z.object({ title: z.string().trim() }),
	output: z.object({ found: z.boolean() }),
});
```

In `search/+handler.ts`, import the Tool from `./+tool.ts`. The handler gets the parsed input and a typed `structured` helper even before you run `asc sync`.

```ts
import tool from './+tool.ts';

export default tool.handler(({ input, structured }) => {
	return structured({ found: input.title === 'Getting Started' });
});
```

1. **Copy the metadata of the real server.** Copy `description`, `title`, `annotations`, `icons`, and `_meta` exactly. The Agent Runtime acts on some of these fields. Ascendo rejects unknown keys in `annotations` and `icons`.
2. **Use schemas that implement Standard Schema and Standard JSON Schema.** Ascendo advertises `input` as `inputSchema` and the optional `output` as `outputSchema`. Both must produce JSON object schemas. Ascendo validates arguments before calling the handler and checks structured results before it sends them.
3. **Return results through the handler context.**
   - A returned string becomes one text block.
   - `structured(value)` returns `structuredContent` plus its JSON as a text block.
   - `file(specifier)` returns a file as a content block. The file extension sets the block type.
   - `error(message)` returns a Tool error that the agent sees.
   - A plain object is not a valid result.
4. **Never throw for an expected failure.** If a handler throws, the whole `asc run` stops. Return `error(...)` for a missing row or a rejected request.
5. **Write stateless handlers.**
   - Given the same input, call number, and starting database state, return the same result and make the same database changes.
   - Define tables, indexes, and triggers in `+schema.ts` or `+schema.sql` before the first call. Handlers may query and change rows, use transactions, and use savepoints. SQLite rejects schema changes, database attachments, and all `PRAGMA` statements except `data_version` during calls.
   - Store all state shared across calls in `db`. Select the adapter with `database` in `+config.ts` or omit it to use raw SQLite.
   - Never read or write mutable globals in the handler or its imports. Keep module initialization free of side effects. Concurrent Sessions share modules. A Recording restores the database but cannot restore a global variable.
   - Use `call.attempt` for the call number. Store any other counters in `db`. Do not depend on the system clock or random values.
   - Ascendo assumes this contract holds. Violations have undefined behavior and can cause a Run to fail or reuse stale results.
6. **Keep private helpers and fixtures in the Tool directory.** Never import another Tool's private files. Put code shared within a Fake Server in `+servers/<server>/_shared/`. Use `evals/_shared/` for code shared across servers. Use static imports so discovery can follow them.
   - Editing `+handler.ts` or a private dependency reruns every Attempt of a Case in each Condition where any Attempt ran that handler. An injected fault or rejected input skips the handler. A Tool error returned by the handler still counts.
   - A change to the Tool catalog, a manifest, the database schema, or a Resource affects both Conditions of every Case or Turn that receives the Fake Server. This includes their transitive imports. A file in either `_shared/` directory that only handlers import counts for each of those handlers.
   - A Turn checks the handlers used in its Recording. A Case that continues it starts from the selected Recording. A Pin compares the full Fake Server.
   - For dependencies first loaded at call time or read without an import, run `asc run full --refresh all` after an edit.

## Resources

Add `+resources.ts` to advertise resources from a Fake Server. Default-export an object that satisfies `Resources` from `@ascendo/core`.

1. **Fixed resources.** Give each entry in `resources` its exact URI as the key. Supply its metadata and either `text` or a base64 `blob`.
2. **Templates.** Use `resourceTemplate()` from `@ascendo/core`. Set `baseUri` to the scheme and authority. For `template` syntax, see the [Route0 README](https://raw.githubusercontent.com/1gr14/route0/main/README.md). Start with `/` and URL-encode literal segments. Ascendo requires named path parameters and rejects optional segments, wildcards, and the query name `__proto__`. The first matching template in declaration order receives the inferred `params` and `search`.
3. **Raw reads.** Add a top-level `read({ uri, db })` if you need to handle other URIs. Ascendo passes the original URI. If a declared path rejects the query and no later template accepts it, the read reports a missing resource.

A reader returns `{ text }`, `{ blob }` with base64 data, or `undefined` for a missing resource. It can provide `mimeType` and `_meta`. If the result of a template omits `mimeType`, Ascendo uses the advertised MIME type.

Read `db` to generate content from the current Session. Ascendo opens a read-only snapshot when the callback first accesses `db`. It reflects Tool writes and the database restored from any Recording that the Session continues. Keep readers and their imports stateless. The same arguments and database snapshot must produce the same content.

The same catalog can serve an imported fixture and generate JSON from the database. This example uses raw SQLite with an `issues` table defined by `+schema.sql`.

```ts
import { resourceTemplate, type Resources } from '@ascendo/core';

import guide from './guide.md' with { type: 'text' };

export default {
	resources: {
		'tracker://guide': { name: 'Guide', mimeType: 'text/markdown', text: guide },
	},
	templates: [
		resourceTemplate({
			baseUri: 'tracker://issues',
			template: '/:id[int]&view(summary|full)=full',
			name: 'Issue',
			mimeType: 'application/json',
			read({ params: { id }, search: { view }, db }) {
				const issue = db.prepare('SELECT * FROM issues WHERE id = ?').get(id);
				if (issue === undefined) return;
				return { text: JSON.stringify(view === 'summary' ? { id, title: issue.title } : issue) };
			},
		}),
	],
} satisfies Resources;
```

For an MCP App, advertise its `ui://` resource and point the Tool's `_meta.ui.resourceUri` to that URI. Use `text/html;profile=mcp-app` as the MIME type for the HTML. The MCP client renders the page.

## Text Fixtures

A Tool or Resource catalog can import a text fixture as a string. Ascendo tracks the imported file in the Fake Server digest.

```ts
import fixture from './fixture.txt' with { type: 'text' };
```

The `asc` launcher enables `--experimental-import-text` automatically. If you call `@ascendo/runner` directly, pass the flag to Node.js. If an older launcher omits the flag, add it to `NODE_OPTIONS` for that command.

## Limits

- A Fake Server offers Tools and resources. It has no MCP prompts or tasks.
- A handler cannot call a model.
