---
name: ascendo-quickstart
description: Use when setting up Ascendo in a plugin project and running its first evaluation.
---

# Quickstart

Load `Skill(ascendo-glossary)` for the terms and the file contract. Run every command from the directory that holds the plugins.

1. **Install the packages.** Install `@ascendo/cli`, `@ascendo/core`, and one adapter per Agent Runtime: `@ascendo/adapter-claude` for Claude Code or `@ascendo/adapter-codex` for Codex. For typed Fake Server tables, add `@ascendo/state-drizzle`. For HTML reports, add `@ascendo/reporter-html`.
2. **Configure `package.json`.** Add the subpath import and the type generation:
   ```json
   {
   	"imports": { "#evals/*": "./evals/*" },
   	"scripts": { "prepare": "asc sync" }
   }
   ```
3. **Include the generated types.** Add `.ascendo/local/types/**/*.d.ts` to `include` in `tsconfig.json`.
4. **Write `evals/+config.ts`.**
   ```ts
   import { claude } from '@ascendo/adapter-claude';
   import type { Config } from '@ascendo/core';
   import { DRIZZLE } from '@ascendo/state-drizzle';

   export default {
   	harness: claude({ model: 'claude-sonnet-5-5' }),
   	database: DRIZZLE,
   	concurrency: 4, // default: 1
   } satisfies Config;
   ```
5. **Supply the credential.** `Skill(ascendo-troubleshooting)` lists the variable for each Agent Runtime and how to pass it.
6. **Keep project files out of the plugins.** List in `.ascignore` the files to keep out of your plugins.
7. **Write the first Cases.** Write Targets and Canaries with `Skill(ascendo-write-case)`. `Skill(ascendo-eval-suite-designs)` says how many each Role needs.
8. **Run the first Wave.** Run `asc run lite` and read the report with `Skill(ascendo-triage-report)`. Fix the Cases until their Runs pass and fail for the intended reasons.
9. **Run the full evaluation.** Run `asc run full`. Its report is the first one eligible as a Pin.
10. **Pin the report.** Run `asc pin` and commit `.ascendo/pins/`. Every later `asc run` compares with this Pin.
