---
name: ascendo-quickstart
description: Use when setting up Ascendo in a plugin project and running its first evaluation.
---

# Quickstart

Load `Skill(ascendo-glossary)` for the terms and the file contract. Run every command from the directory that holds the plugins.

To use MCP, install `@ascendo/mcp` alongside the CLI. Configure the host to launch `asc mcp` over stdio from the project root under the name `ascendo`. Supply credentials through its environment. Check the client for [MCP Tasks](https://tasks.extensions.modelcontextprotocol.io/specification/2026-07-28/tasks) before using `ascendo:run_suite`. The interactive report viewer also requires [MCP Apps](https://apps.extensions.modelcontextprotocol.io/api/) and `@ascendo/reporter-html`. Keep `asc sync` in the project script even if you use `ascendo:sync_suite` interactively.

1. **Install the packages.** Install `@ascendo/cli`, `@ascendo/core`, and one adapter per Agent Runtime: `@ascendo/adapter-claude` for Claude Code or `@ascendo/adapter-codex` for Codex. For typed Fake Server tables, add `@ascendo/state-drizzle`. For HTML reports, add `@ascendo/reporter-html`.
2. **Configure `package.json`.** Add the subpath import and the type generation:
   ```json
   {
   	"imports": { "#evals/*": "./evals/*" },
   	"scripts": { "prepare": "asc sync" }
   }
   ```
   Tell the user that they now commit the stored Runs with their transcripts. Teammates then reuse them. For a public repository or a Suite with real data, recommend `asc sync --share results`. The sharing reference of `Skill(ascendo-glossary)` compares the levels.
3. **Include the generated types.** Add `.ascendo/+local/+types/**/*.d.ts` to `include` in `tsconfig.json`.
4. **Write `evals/+config.ts`.** Use a list for `harness` even with one Agent Runtime. The [example](#example-configuration) uses Claude Code and Drizzle. Omit the `DRIZZLE` import and `database` if the Suite needs no database adapter.
5. **Supply the credential.** `Skill(ascendo-troubleshooting)` lists the variable for each Agent Runtime and how to pass it.
6. **Keep project files out of the plugins.** List in `.ascignore` the files to keep out of the plugins.
7. **Write the first Cases.** Write Targets and Canaries with `Skill(ascendo-write-case)`. `Skill(ascendo-eval-suite-designs)` says how many each Role needs.
8. **Run the first Wave.** Use `asc run lite` or `ascendo:run_suite`. Read the report with `Skill(ascendo-triage-report)`. Identify invalid setups and Grader errors. Preserve genuine plugin failures.
9. **Recommend a reference.** Use `Skill(ascendo-triage-report)` to evaluate the accepted version with `asc run full` or `ascendo:run_suite`. Present the report for review.

## Example Configuration

```ts
import { claude } from '@ascendo/adapter-claude';
import type { Config } from '@ascendo/core';
import { DRIZZLE } from '@ascendo/state-drizzle';

export default {
	harness: [claude({ model: 'claude-sonnet-5-5' })],
	database: DRIZZLE,
	concurrency: 4, // default: 1
} satisfies Config;
```
