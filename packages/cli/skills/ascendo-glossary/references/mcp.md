# Fake Servers

Ascendo runs offline. Every MCP server used by your plugin gets a Fake Server that answers from its own SQLite database. Both sides of the comparison see the same Fake Servers. The Verdict therefore shows what the plugin adds on top of servers your users already have.

The agent sees only what a Fake Server advertises and returns. Wherever the model or the Agent Runtime reads something, copy the real server exactly.

## Layout

Each Fake Server lives in `+servers/<server>/`. The agent sees its Tools as `mcp__<server>__<tool>`.

- `+schema.ts`: the tables, written for the database adapter in `+config.ts` (e.g., `DRIZZLE` from `@ascendo/state-drizzle`).
- `+schema.sql`: optional SQL for what the schema cannot express (e.g., FTS5 or `vec0` virtual tables and triggers). It runs after `+schema.ts`. With `DRIZZLE`, declare each virtual table in `+schema.ts` as a view with `.existing()` to query it. A World cannot fill such a view with rows.
- `<tool>.ts`: one Tool. The file name without `.ts` is the Tool name.
- `+resources.ts`: an optional catalog of MCP resources and their read callback.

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

## Resources

Add `+resources.ts` to advertise resources from a Fake Server. Default-export an object that satisfies `Resources` from `@ascendo/core`.

Run `asc sync` to infer `db` for Tool handlers, Resource readers, and Graders from `+config.ts`. Use `satisfies Config` to preserve the adapter type. Omitting `database` selects raw SQLite.

1. **Fixed resources.** Give each entry in `resources` its exact URI as the key. Supply its metadata and either `text` or a base64 `blob`.
2. **Templates.** Use `resourceTemplate()` from `@ascendo/core`. Set `baseUri` to the scheme and authority. For `template` syntax, see the [Route0 README](https://raw.githubusercontent.com/1gr14/route0/main/README.md). Start with `/` and URL-encode literal segments. Ascendo requires named path parameters and rejects optional segments, wildcards, and the query name `__proto__`. The first matching template in declaration order receives the inferred `params` and `search`.
3. **Raw reads.** Add a top-level `read({ uri, db })` if you need to handle other URIs. Ascendo passes the original URI. If a declared path rejects the query and no later template accepts it, the read reports a missing resource.

A reader returns `{ text }`, `{ blob }` with base64 data, or `undefined` for a missing resource. It can provide `mimeType` and `_meta`. If the result of a template omits `mimeType`, Ascendo uses the advertised MIME type.

Read `db` to generate content from the current Session. Ascendo opens a read-only snapshot when the callback first accesses `db`. It reflects Tool writes and the database restored from any Recording that the Session continues. Keep no mutable state in the resource module.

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

A Tool or resource catalog can import a text fixture as a string. Ascendo tracks the imported file in the Fake Server digest.

```ts
import fixture from './fixture.txt' with { type: 'text' };
```

Include `--experimental-import-text` in `NODE_OPTIONS` when you run Ascendo.

## Limits

- A Fake Server offers Tools and resources. It has no MCP prompts or tasks.
- A handler cannot call a model.
