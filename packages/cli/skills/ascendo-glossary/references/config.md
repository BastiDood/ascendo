# Configuration

`asc run` evaluates the plugins in the current directory, which holds either a marketplace with `.claude-plugin/marketplace.json` or a single plugin. `--marketplace <dir>` points it elsewhere. The Suite lives in `evals/` unless `--suite <dir>` says otherwise.

Use both options with `list`, `run`, `clean list`, `clean unused`, and `clean superseded`. Only `--suite` applies to `sync`. Neither applies to `pin` or `mcp`. Put command options after the command and its Mode. For example, use `asc run lite --suite checks --marketplace plugins --refresh plugin tracker`.

## List Pending Cases

Run `asc list --suite checks --marketplace plugins tracker` to list Pending Cases in the `tracker` Group. For MCP, use `ascendo:list_cases`. Omit the globs to inspect the whole Suite. Each Case ID appears once on its own line. An empty list prints nothing. Run it while the checkout is idle.

A Pending Case needs a new agent Session in either Condition on at least one Agent Runtime. This includes Cases that have never run. A Version Mismatch or regrading alone does not put a Case on the list.

The list follows the Attempts of `asc run lite` over the stored Runs. It ends at the first Attempt that stored Sessions cannot finish. New scores could change what comes after it.

## `+config.ts`

`evals/+config.ts` default-exports a `Config` from `@ascendo/core`.

| Key                        | Value                                                                                                                                                                                                                                                                                                                |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `harness`                  | Required. List at least one Agent Runtime. Use `claude` from `@ascendo/adapter-claude` or `codex` from `@ascendo/adapter-codex`. See [Claude Code](./claude-code.md) and [Codex](./codex.md) for settings.                                                                                                           |
| `database`                 | The database adapter for the Fake Servers (e.g., `DRIZZLE` from `@ascendo/state-drizzle`). You need it for a `+schema.ts` or a World with rows.                                                                                                                                                                      |
| `concurrency`              | How many sessions run at once. Agent Sessions and Judge votes both count. Claude Code sends the first Session of one Attempt of a Conversation alone. The other Attempts start when it ends, so that they can read its prompt cache. The Votes of a Judge do the same. Codex starts all of them at once. Default: 1. |
| `maxRuns`                  | The most Attempts of each Case in each Condition. Defaults to 5. Minimum 3. `lite` uses 1 to 3 Attempts. `full` uses 3 through `maxRuns`.                                                                                                                                                                            |
| `judge.votes`              | Default Votes per Judge. Use a positive integer. Defaults to 1. Each Group, Case, or Judge can override it.                                                                                                                                                                                                          |
| `grader.zeroOnFailure`     | Set the Run Score to zero when a Grader fails in either Condition. Defaults to `false`.                                                                                                                                                                                                                              |
| `grader.blockOnFailure`    | Block the later Cases of an Attempt when a Grader of an earlier message fails. A Blocked Plugin Run also fails `asc run`. Defaults to `false`. Set it on single Graders instead of the whole Suite.                                                                                                                  |
| `grader.enforcement`       | Set default Grader requirements per Case. Each leaf inherits independently. See [failure limits and comparisons](graders.md#failure-tolerance-recipes).                                                                                                                                                              |
| `session.servers`          | Fake Servers for Root Cases. Defaults to all. Use `[]` for none.                                                                                                                                                                                                                                                     |
| `session.plugins`          | The plugins every Case loads. Default: every plugin in the directory.                                                                                                                                                                                                                                                |
| `dangerouslyDeclaredReads` | Optional. List the files each program can read. See [Declared Reads](#declared-reads).                                                                                                                                                                                                                               |

Give each Agent Runtime a unique `id`. Claude Code defaults to `claude`. Codex defaults to `codex`. Ascendo uses the ID for reports and Pins. In [Case front matter](./cases.md#front-matter), `harness` maps an ID to the overrides of that Case. They apply to both Conditions. Every Case runs on every Agent Runtime in the list.

Write a full model ID such as `claude-opus-5-6`. An alias such as `opus` moves to newer models. Ascendo would then reuse Runs of an older model.

Never change `model` together with the plugin or a Case. Run the unchanged plugin on the new model and pin that report first. `Skill(ascendo-triage-report)` has the steps.

A custom database adapter requires a stable `id` and can provide a `settings` object with its resolved options. Ascendo includes these values in the digests of the Fake Servers that use the adapter.

Set `judge.votes` to choose how many Votes each Judge casts. To choose which Agent Runtime casts them or override its defaults, [configure the Judge](./graders.md#judges).

This Suite loads the `support` plugin and the `orders` Fake Server. Each Judge casts three Votes. A failed Grader sets the Run Score to zero.

```ts
import { claude } from '@ascendo/adapter-claude';
import type { Config } from '@ascendo/core';

export default {
	harness: [claude()],
	maxRuns: 5,
	session: { plugins: ['support'], servers: ['orders'] },
	judge: { votes: 3 },
	grader: { zeroOnFailure: true },
} satisfies Config;
```

## Shell Network Access

Set `allowedDomains` in `claude()` or `codex()` to control shell downloads. For example, use `allowedDomains: ['registry.npmjs.org']` for npm. Include each redirect host. Use exact hostnames without schemes, ports, paths, or wildcards.

A Case inherits the list unless its front matter replaces it under the Harness ID. Use `[]` for offline access or `null` for unrestricted public hosts. Check the [Claude Code limits on native Windows](./claude-code.md#settings) before relying on a list. Hosted web tools have separate controls.

## Declared Reads

Use `dangerouslyDeclaredReads` only when you can account for every plugin file a program might read. Ascendo cannot check the list. A missing file can leave a Case with outdated Evidence. An extra file can cost a rerun. Follow `Skill(ascendo-reuse-friendly-plugin-layouts)` to check the reads before you declare them.

By default, Ascendo assumes a script can read every loaded plugin. This applies when the script path appears in the prompt, a tool call, or tool output. On Claude Code, a shell hook or a program directly in `bin/` extends that assumption to every Run that loads the plugin.

In this example, `scripts/refund.py` imports `scripts/policy.py`. That module reads the policies. A shell hook runs `hooks/guard.py`. The shell can run `bin/orders` by name.

```ts
import { claude } from '@ascendo/adapter-claude';
import type { Config } from '@ascendo/core';

export default {
	harness: [claude()],
	dangerouslyDeclaredReads: {
		support: {
			'scripts/refund.py': ['scripts/policy.py'],
			'scripts/policy.py': ['skills/policies/'],
			'hooks/guard.py': ['skills/guard-rules/'],
			'bin/orders': ['skills/orders/orders.json'],
		},
	},
} satisfies Config;
```

Use the plugin name as the outer key. Each inner key is an exact file path from the plugin root.

- List the files the program can read. Use one `.gitignore` pattern per item. Patterns are relative to the plugin root and match case exactly. Each pattern must match at least one file. Ascendo combines the matches.
- Each program counts as reading itself. Use `[]` if it reads no other plugin file.
- Ascendo follows declarations recursively. Here, `scripts/refund.py` also counts as reading everything in `skills/policies/`.
- If a program can read another plugin, leave that program undeclared. If Ascendo requires an entry for it, omit the entire plugin from `dangerouslyDeclaredReads`.

### Required Entries on Claude Code

For each plugin you list, declare all code it can start on its own. Check the other plugins the Case loads too. One undeclared shell hook in any of them prevents declarations from saving reruns for that Case.

1. List every file directly in `bin/` except Markdown files.
2. Check each shell hook. Ascendo scans the command and its arguments for plugin paths and program names. It does not interpret shell syntax. Add an entry for each referenced file except Markdown files.
3. For a JavaScript mod, declare the hook file that lists its `modules`. For `.lsp.json`, declare that file. For `lspServers` or `settings` in a manifest, declare the manifest. Include every file the code can read or the setting can load.
4. Check a root `SKILL.md` with hooks when the plugin has no `skills/` directory. Also check skills with `paths` that contain hooks or inline shell commands. Declare the Markdown file itself when Ascendo requires it. Other Markdown files can appear in a list of reads but cannot serve as program keys.

Hooks of type `prompt`, `http`, or `mcp_tool` need no entry. For an `agent` hook, Ascendo checks the agent's tool calls.

| Hook Command                                     | Required Entry                                            |
| ------------------------------------------------ | --------------------------------------------------------- |
| `python3 "${CLAUDE_PLUGIN_ROOT}/hooks/guard.py"` | `hooks/guard.py`                                          |
| `orders lookup`                                  | `bin/orders`                                              |
| `cd "${CLAUDE_PLUGIN_ROOT}" && python3 x.py`     | The hook file. Include `x.py` and every file it can open. |
| `cat "${CLAUDE_PLUGIN_ROOT}"/rules/*.json`       | The hook file. Include `rules/*.json`.                    |
| `npx prettier --check .`                         | None if the command reads no plugin files.                |

A command can use the environment to find the plugin without naming it. Ascendo then assumes it reads no plugin files. If it does, declare those reads under the hook file. That entry applies to every command in the file. It does not replace entries for programs the commands name.

If Ascendo cannot resolve a command in a marketplace entry, omit the plugin from `dangerouslyDeclaredReads`. The marketplace entry has no file path inside the plugin.

This example covers an inline hook in `hooks/hooks.json` and a language server configured in `.lsp.json`.

```ts
import { claude } from '@ascendo/adapter-claude';
import type { Config } from '@ascendo/core';

export default {
	harness: [claude()],
	dangerouslyDeclaredReads: {
		support: {
			'hooks/hooks.json': ['hooks/', 'skills/guard-rules/'],
			'.lsp.json': ['server/'],
		},
	},
} satisfies Config;
```

### Rerun Conditions

An edit to an Always-Loaded File repeats the Plugin Runs of every Case that loads the plugin. Changing the set of files a declaration covers does the same. For other edits, check how a Run could have reached the file.

| Program                                   | When Its Reads Count                                                                                  |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Declared Script                           | Its path appears in the prompt, a tool call, or tool output. The Case can also list it in `triggers`. |
| Program in `bin/` on Claude Code          | A tool call contained its name without the extension. A full path also counts.                        |
| Inline Shell Command on Claude Code       | Ascendo checks the paths and names in the command just as it checks a tool call.                      |
| Shell Hook on Claude Code                 | Claude Code reported the event for any loaded plugin. All hooks for that event count together.        |
| Hook without a Reported Event             | Every Run that loads the plugin. This includes `SessionEnd`.                                          |
| Language Server, Mod, or Manifest Setting | Every Run that loads the plugin.                                                                      |

A bare name can match part of another word. Ascendo can miss a name assembled at run time or code started by a field it does not recognize. If you suspect a missed read, refresh the affected Plugin Runs with `asc run lite --refresh plugin` and their Case globs.

When a Run invokes a skill with hooks in its front matter, Ascendo assumes the Run read every loaded plugin in full. A declaration for automatic loading does not change this rule.

Ascendo cannot run plugin hooks on Codex. Codex does not add `bin/` to `PATH`. The usual rules for Always-Loaded Files and explicit paths still apply.

Ascendo stops before the first Run for an unknown plugin, an invalid program path, an unmatched pattern, or a missing required entry. A successful check does not prove that a declaration is complete. Check each Disclosed Run as described in `Skill(ascendo-triage-report)`.

## Project Files

- `package.json` maps `"#evals/*": "./evals/*"` in `imports`. The generated types import through this mapping.
- `asc sync` writes the types of the Fake Servers to `.ascendo/+local/+types/`. Add `.ascendo/+local/+types/**/*.d.ts` to `tsconfig.json`.
- `asc sync` also writes `.ascendo/.gitignore` and `.ascendo/.gitattributes`. By default, you commit the Pins and the stored Runs with their transcripts. Use the flag `--share` to commit less (see [Sharing the Cache](./sharing.md)).
- `.ascignore` lists project files to exclude from your plugins. It uses the syntax of `.gitignore`. It applies after every `.gitignore` to the plugins inside the project directory. A negated pattern restores a file that Git ignores (e.g., `!dist/` for build output that a hook loads).
