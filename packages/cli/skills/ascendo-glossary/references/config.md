# Configuration

`asc run` evaluates the plugins in the current directory, which holds either a marketplace with `.claude-plugin/marketplace.json` or a single plugin. `--marketplace <dir>` points it elsewhere. The Suite lives in `evals/` unless `--suite <dir>` says otherwise.

Use both options with `list`, `run`, and `clean`. Only `--suite` applies to `sync`. Neither applies to `pin` or `mcp`. Put command options after the command and its Mode. For example, use `asc run lite --suite checks --marketplace plugins --refresh plugin tracker`.

## List Pending Cases

Run `asc list --suite checks --marketplace plugins tracker` to list Pending Cases in the `tracker` Group. For MCP, use `ascendo:list_cases`. Omit the globs to inspect the whole Suite. Each Case ID appears once on its own line. An empty list prints nothing. Run it while the checkout is idle.

A Pending Case needs a new agent Session in either Condition on at least one selected Agent Runtime. This includes Cases that have never run. A Version Mismatch or regrading alone does not put a Case on the list.

The list covers the First Wave and any stored Second Wave plan for the selection. It cannot predict a new Second Wave.

## `+config.ts`

`evals/+config.ts` default-exports a `Config` from `@ascendo/core`.

| Key                        | Value                                                                                                                                                                                                                                                                                                           |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `harness`                  | Required. One Agent Runtime or a list. `claude({ ... })` from `@ascendo/adapter-claude` sets up Claude Code. `codex({ ... })` from `@ascendo/adapter-codex` sets up Codex. Each takes its own settings, an optional `id`, and an optional `judge`. See [Claude Code](./claude-code.md) and [Codex](./codex.md). |
| `database`                 | The database adapter for the Fake Servers (e.g., `DRIZZLE` from `@ascendo/state-drizzle`). You need it for a `+schema.ts` or a World with rows.                                                                                                                                                                 |
| `concurrency`              | How many sessions run at once. Runs, Judge votes, and Conversation recordings all count. Claude Code runs one Run per Case and side at a time. It waits for the first Vote of each Judge before starting the rest. Codex can run both groups in parallel. Default: 1.                                           |
| `stopOnRecordingFailure`   | Set to `true` to validate selected Recordings before starting any Case. A failed assertion or Recording error stops the Invocation across all Harnesses. Concurrent Sessions can still incur costs. Defaults to `false`.                                                                                        |
| `maxRuns`                  | The most Runs per Case and side that `asc run full` plans for a Role. Defaults to 5. Minimum 3.                                                                                                                                                                                                                 |
| `judge.votes`              | Default Votes per Judge. Use a positive integer. Defaults to 1. Each Group, Case, or Judge can override it.                                                                                                                                                                                                     |
| `grader.zeroOnFailure`     | Set the Run Score to zero when a Grader fails in either Condition. Defaults to `false`.                                                                                                                                                                                                                         |
| `grader.enforcement`       | Set default Grader requirements per Case. Each leaf inherits independently. See [failure limits and comparisons](graders.md#failure-tolerance-recipes).                                                                                                                                                         |
| `session.servers`          | Fake Servers for Cases and first Turns. Defaults to all. Use `[]` for none.                                                                                                                                                                                                                                     |
| `session.plugins`          | The plugins every Case loads. Default: every plugin in the directory.                                                                                                                                                                                                                                           |
| `dangerouslyDeclaredReads` | What the scripts of each plugin read, by plugin name. See [Declared Script Reads](#declared-script-reads). Default: no declarations.                                                                                                                                                                            |

If a Suite has two Agent Runtimes, give them different IDs. The ID names the reports of the Agent Runtime, its Pin, and its key under `harness` in front matter.

Set defaults for each Agent Runtime in `+config.ts`. A Case or Turn overrides settings under `harness.<id>` for both Conditions. A Case runs only on the IDs it lists. An unknown ID fails discovery.

Use nested objects for the defaults that a Case can override. The Suite's `judge.votes` sets the number of Votes. The `judge` option of an Agent Runtime chooses which Agent Runtime casts them.

For a support plugin that uses the orders server, you might want three Votes per Judge and a score of zero whenever any check fails. Set both defaults in the Suite configuration.

```ts
export default {
	harness: claude({ model: 'claude-sonnet-5-5' }),
	maxRuns: 5,
	session: { plugins: ['support'], servers: ['orders'] },
	judge: { votes: 3 },
	grader: { zeroOnFailure: true },
} satisfies Config;
```

## Declared Script Reads

Ascendo cannot see what a script reads. A Run whose tool call or output names a script of a plugin therefore counts as having read every loaded plugin. `dangerouslyDeclaredReads` tells Ascendo what each script reads instead. The Run then counts as having read only the declared files.

For example, suppose you verified that the Python scripts in the `tracker` plugin read only templates and a shared schema. Declare both dependencies so an edit to either invalidates the affected Runs.

```ts
export default {
	harness: claude({ model: 'claude-sonnet-5-5' }),
	dangerouslyDeclaredReads: {
		tracker: [{ files: ['scripts/*.py'], reads: ['templates/', 'data/schema.json'] }],
	},
} satisfies Config;
```

- Each key is a plugin name. Each entry has `files` and `reads`.
- `files` selects scripts. `reads` names the files that running them can read. A script always counts as reading itself.
- Patterns use the syntax of `.gitignore`. They are relative to the plugin root. They match letter case exactly on every system.
- A script that two entries select reads the files of both.
- A script that reads a script of another entry also reads what that entry declares. Scripts that read each other share their reads.
- A declaration covers only its own plugin. A script that reads another plugin cannot declare it.
- A declaration change that adds or removes a declared file reruns every Case that loads the plugin.

`asc run` fails before any Run when a key names no plugin, when a pattern matches no file, or when a `files` pattern selects a Markdown file.

Ascendo trusts each declaration. It cannot check it. If a script reads a file that its entry misses, an edit to that file can cause Ascendo to reuse outdated evidence. Every Run that relied on a declaration is a Disclosed Run. `Skill(ascendo-reuse-friendly-plugin-layouts)` shows how to find what a script reads.

## Project Files

- `package.json` maps `"#evals/*": "./evals/*"` in `imports`. The generated types import through this mapping.
- `asc sync` writes the types of the Fake Servers to `.ascendo/+local/+types/`. Add `.ascendo/+local/+types/**/*.d.ts` to `tsconfig.json`.
- `asc sync` also writes `.ascendo/.gitignore` and `.ascendo/.gitattributes`. By default, you commit the Pins and the stored Runs with their transcripts. Use the flag `--share` to commit less (see [Sharing the Cache](./sharing.md)).
- `.ascignore` lists project files to exclude from your plugins. It uses the syntax of `.gitignore`. It applies after every `.gitignore` to the plugins inside the project directory. A negated pattern restores a file that Git ignores (e.g., `!dist/` for build output that a hook loads).
