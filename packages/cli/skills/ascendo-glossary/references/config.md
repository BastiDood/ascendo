# Configuration

`asc run` evaluates the plugins in the current directory, which holds either a marketplace with `.claude-plugin/marketplace.json` or a single plugin. `--marketplace <dir>` points it elsewhere. The Suite lives in `evals/` unless `--suite <dir>` says otherwise.

## `+config.ts`

`evals/+config.ts` default-exports a `Config` from `@ascendo/core`.

| Key                        | Value                                                                                                                                                                                                                                                                                                           |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `harness`                  | Required. One Agent Runtime or a list. `claude({ ... })` from `@ascendo/adapter-claude` sets up Claude Code. `codex({ ... })` from `@ascendo/adapter-codex` sets up Codex. Each takes its own settings, an optional `id`, and an optional `judge`. See [Claude Code](./claude-code.md) and [Codex](./codex.md). |
| `database`                 | The database adapter for the Fake Servers (e.g., `DRIZZLE` from `@ascendo/state-drizzle`). You need it for a `+schema.ts` or a World with rows.                                                                                                                                                                 |
| `concurrency`              | How many sessions run at once. Runs, Judge votes, and Conversation recordings all count. The Runs of one Case and side run one after another to share the prompt cache. Slots stay empty when fewer Case and side pairs have Runs left. Default: 1.                                                             |
| `maxRuns`                  | The most Runs per Case and side that `asc run full` plans for a Role. Defaults to 5. Minimum 3.                                                                                                                                                                                                                 |
| `votes`                    | Default Votes per Judge. Use a positive integer. Defaults to 3. Each Case or Judge can override it.                                                                                                                                                                                                             |
| `zeroOnFailure`            | Set the Run Score to zero when a Grader fails in either Condition. Defaults to `false`.                                                                                                                                                                                                                         |
| `propagateOnFailure`       | Fail `asc run` when a Grader fails on a Plugin Run. Defaults to `false`.                                                                                                                                                                                                                                        |
| `servers`                  | Fake Servers for Cases and first Turns. Defaults to all. Use `[]` for none.                                                                                                                                                                                                                                     |
| `plugins`                  | The plugins every Case loads. Default: every plugin in the directory.                                                                                                                                                                                                                                           |
| `dangerouslyDeclaredReads` | What the scripts of each plugin read, by plugin name. See [Declared Script Reads](#declared-script-reads). Default: no declarations.                                                                                                                                                                            |

If a Suite has two Agent Runtimes, give them different IDs. The ID names the reports of the Agent Runtime, its Pin, and its front matter key.

Set defaults for each Agent Runtime in `+config.ts`. A Case or Turn overrides individual settings under the Agent Runtime ID in its front matter. Both Plugin Runs and Baseline Runs use the override for that Case or Turn only.

## Declared Script Reads

Ascendo cannot see what a script reads. A Run whose tool call or output names a script of a plugin therefore counts as having read every loaded plugin. `dangerouslyDeclaredReads` tells Ascendo what each script reads instead. The Run then counts as having read only the declared files.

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

Ascendo trusts each declaration. It cannot check it. If a script reads a file that its entry misses, an edit to that file leaves the Cases that ran the script stale. Every Run that relied on a declaration is a Disclosed Run. `Skill(ascendo-reuse-friendly-plugin-layouts)` shows how to find what a script reads.

## Project Files

- `package.json` maps `"#evals/*": "./evals/*"` in `imports`. The generated types import through this mapping.
- `asc sync` writes the types of the Fake Servers to `.ascendo/local/types/`. Add `.ascendo/local/types/**/*.d.ts` to `tsconfig.json`.
- `asc sync` also writes `.ascendo/.gitignore`. It ignores everything in `.ascendo/` except the Pins in `.ascendo/pins/`. Commit the Pins.
- `.ascignore` lists project files to exclude from your plugins. It uses the syntax of `.gitignore`. It applies after every `.gitignore` to the plugins inside the project directory. A negated pattern restores a file that Git ignores (e.g., `!dist/` for build output that a hook loads).
