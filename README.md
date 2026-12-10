# Ascendo

## Quickstart

Ascendo requires Node.js 26.12 or later. Run every command from the directory that holds your plugins.

### Install the Packages

Install `@ascendo/cli`, `@ascendo/core`, and one adapter per Agent Runtime: `@ascendo/adapter-claude` for Claude Code or `@ascendo/adapter-codex` for Codex. Install them with pnpm. Other package managers do not install the [Agent Skills](#agent-skills).

```sh
pnpm add --save-dev @ascendo/cli @ascendo/core @ascendo/adapter-claude
```

### Configure the Project

Add the subpath import and the type generation to `package.json`:

```json
{
	"imports": { "#evals/*": "./evals/*" },
	"scripts": { "prepare": "asc sync" }
}
```

Add `.ascendo/local/types/**/*.d.ts` to `include` in `tsconfig.json`. Then write `evals/+config.ts`:

```ts
import { claude } from '@ascendo/adapter-claude';
import type { Config } from '@ascendo/core';

export default {
	harness: claude({ model: 'claude-sonnet-5-5' }),
	concurrency: 4,
} satisfies Config;
```

### Write the First Case

Each Case is a directory below `evals/+cases/`. Its path there is its ID. Write the first user message in `+prompt.md`:

```md
---
role: target
---

Triage the failing tests in this repository.
```

Write a Grader in `+graders/`. A `.md` Grader is a Judge: a model grades the Run against its rubric.

```md
PASS when the reply names the cause of every failing test. FAIL otherwise.
```

### Run the Evaluation

`asc` does not load `.env` files on its own. Rely on the native `--env-file` flag of the runner.

- Set `ANTHROPIC_API_KEY` or `CLAUDE_CODE_OAUTH_TOKEN` (via `claude setup-token`) for Claude Code.
- Set `CODEX_API_KEY` for Codex.

```sh
pnpm asc run lite
```

`asc run lite` runs every Case 3 times with your plugin and 3 times without it. It grades every Run, then it gives a Verdict for each Role: whether your plugin improved, sustained, or regressed the score. Fix the Cases until their Runs pass and fail for the intended reasons. Ascendo stores every Run in `.ascendo/store/`. A later `asc run` reuses the Runs that your changes did not affect.

```sh
pnpm asc run full
pnpm asc pin
```

`asc run full` continues from the stored Runs. It adds a second Wave that sizes each Verdict to its target. `maxRuns` in `+config.ts` caps it at 10 Runs per Case and side by default.

`asc pin` saves the score tallies of that report in `.ascendo/pins/` as the Pin. Commit the directory. Every later `asc run` compares its results with the Pin. It exits with code 2 when the Plugin Runs of a Role regress against the Pin.

## Agent Skills

Ascendo comes bundled with Agent Skills for writing robust Cases, designing an efficient Suite, interpreting reports/results, and fixing failed commands. There are three supported installation paths: `pnpm`, Claude Code, and Codex.

### `pnpm`

> [!NOTE]
> This is the recommended default for most users.

`pnpm add` installs the skills together with `@ascendo/cli`. Approve them when `pnpm` asks.

### Claude Code

```sh
claude plugin marketplace add BastiDood/ascendo
claude plugin install ascendo@ascendo
```

### Codex

```sh
codex plugin marketplace add BastiDood/ascendo
codex plugin add ascendo@ascendo
```

## Contributing

See [the contributing guide](./CONTRIBUTING.md) for the developer workflow and its commands.

## License

Ascendo is licensed under the [Apache License 2.0](./LICENSE.txt).
