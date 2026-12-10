# Configuration

`asc run` evaluates the plugins in the current directory, which holds either a marketplace with `.claude-plugin/marketplace.json` or a single plugin. `--marketplace <dir>` points it elsewhere. The Suite lives in `evals/` unless `--suite <dir>` says otherwise.

## `+config.ts`

`evals/+config.ts` default-exports a `Config` from `@ascendo/core`.

| Key           | Value                                                                                                                                                                                                                                                                                                           |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `harness`     | Required. One Agent Runtime or a list. `claude({ ... })` from `@ascendo/adapter-claude` sets up Claude Code. `codex({ ... })` from `@ascendo/adapter-codex` sets up Codex. Each takes its own settings, an optional `id`, and an optional `judge`. See [Claude Code](./claude-code.md) and [Codex](./codex.md). |
| `database`    | The database adapter for the Fake Servers (e.g., `DRIZZLE` from `@ascendo/state-drizzle`). You need it for a `+schema.ts` or a World with rows.                                                                                                                                                                 |
| `concurrency` | How many sessions run at once. Runs, Judge votes, and Conversation recordings all count. The Runs of one Case and side run one after another to share the prompt cache. Slots stay empty when fewer Case and side pairs have Runs left. Default: 1.                                                             |
| `maxRuns`     | The most Runs per Case and side that `asc run full` plans for a Role. Default: 10. Minimum: 3.                                                                                                                                                                                                                  |
| `plugins`     | The plugins every Case loads. Default: every plugin in the directory.                                                                                                                                                                                                                                           |

If a Suite has two Agent Runtimes, give them different IDs. The ID names the reports of the Agent Runtime, its Pin, and its front matter key.

## Project Files

- `package.json` maps `"#evals/*": "./evals/*"` in `imports`. The generated types import through this mapping.
- `asc sync` writes the types of the Fake Servers to `.ascendo/local/types/`. Add `.ascendo/local/types/**/*.d.ts` to `tsconfig.json`.
- `asc sync` also writes `.ascendo/.gitignore`. It ignores everything in `.ascendo/` except the Pins in `.ascendo/pins/`. Commit the Pins.
- `.ascignore` lists project files to exclude from your plugins. It uses the syntax of `.gitignore`. It applies after every `.gitignore` to the plugins inside the project directory. A negated pattern restores a file that Git ignores (e.g., `!dist/` for build output that a hook loads).
