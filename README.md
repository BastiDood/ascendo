# Ascendo

_Ascendo is a harness-agnostic offline evaluation framework for statistically significant results._

> [!CAUTION]
> **Ascendo is still highly experimental.** Minor releases in the `0.x` series can introduce breaking changes to the layout and contents of `.ascendo/` directories, CLI flags, configuration keys + values, report formats, and harness adapter defaults.

Many eval harnesses (such as [`claude plugin eval`](https://code.claude.com/docs/en/plugin-evals), [Mastra](https://mastra.ai/docs/evals/overview), and [`eve eval`](https://eve.dev/docs/evals)) compare pass counts and mean scores against fixed thresholds. None of them tests whether a change in score indeed exceeds the noise of a nondeterministic agent. Each case also gets a fixed number of runs; nothing checks whether that number is enough. Anecdotally, agents then loop over insignificant feedback that model variance alone explains. In practice, that means spending more time and tokens (money!) looping on nothing-burgers.

Even a real change in score is hard to attribute. Because these harnesses fold every case into one score, a plugin that improves on its own tasks can quietly break unrelated ones. A naïve total then hides the breakage behind the aggregate score. A fixed threshold also cannot tell a plugin regression from a model update.

All of this is on top of the fact that many eval harnesses are wasteful about their previous runs. Most of these harnesses rerun every case after every edit. Others cache exact model requests or fingerprint the whole working directory. Either way, one edit to the plugin throws away nearly all previous runs.

Some harnesses do rerun selectively. For instance, [`agent-eval`](https://github.com/vercel-labs/agent-eval) skips an eval until its own files or the config change. However, that cache is coarse: one change to the experiment config reruns every eval. Selective reuse matters when optimizing the iteration speed of tight feedback loops, where a developer or an agent edits the plugin between runs.

Ascendo addresses each of the problems above:

- **Significant verdicts:** each verdict tests whether a change in score exceeds the noise between runs. Otherwise, the verdict is `INCONCLUSIVE`.
- **Adaptive stopping.** `asc run lite` uses 1 to 3 attempts per role. `asc run full` uses 3 to 5 by default so you can see whether individual cases pass consistently.
- **Shared conversations:** cases that follow the same earlier message share its reply. Each attempt sends every message only once.
- **Targets and canaries:** Targets check that your plugin helps. Canaries check that it breaks nothing that already worked. Each role gets its own verdict.
- **Pins:** CI compares each `asc run` with a committed pin to catch improvements and regressions. The report also compares the runs without your plugin against the pin. A drop in that baseline points at an update of the agent runtime (e.g., a new model), not a plugin regression.
- **Usage-tracked run caching:** each run records which files of your plugin it used. A later `asc run` reuses the runs of a case until you change one of them or the case itself. Editing a grader rescores the stored runs.

> [!IMPORTANT]
> Currently, only Claude Code (via [Claude Agent SDK](https://code.claude.com/docs/en/agent-sdk/overview)) and [Codex SDK](https://learn.chatgpt.com/docs/codex-sdk) are supported.

[Claude Agent SDK]: https://code.claude.com/docs/en/agent-sdk/overview
[Codex SDK]: https://learn.chatgpt.com/docs/codex-sdk

## Quickstart

Use Node.js 26.5.0 or later in the 26.x line. Ascendo uses experimental text imports to load SQL and Markdown. It uses `Map.prototype.getOrInsertComputed` to track module dependencies. Run every command from the directory that holds your plugins.

### Install the Packages

- Install the CLI from [`@ascendo/cli`](./packages/cli).
- Install [`@ascendo/core`](./packages/core) for the framework configuration.
- Install one adapter per agent runtime:
  - [`@ascendo/adapter-claude`](./packages/adapter-claude) for Claude Code
  - [`@ascendo/adapter-codex`](./packages/adapter-codex) for Codex.
- The example includes two optional packages.
  - [`@ascendo/state-drizzle`](./packages/state-drizzle) stores fake server state in SQLite.
  - [`@ascendo/reporter-html`](./packages/reporter-html) adds a browsable report with charts. The CLI loads it automatically.
- Install the [Agent Skills](#agent-skills). These are automatically offered by `pnpm`; other package managers don't support it _yet._

```sh
# Example: Claude Code
pnpm add --save-dev \
  @ascendo/cli \
  @ascendo/core \
  @ascendo/adapter-claude \
  @ascendo/state-drizzle \
  @ascendo/reporter-html
```

### Configure the Project

Add the subpath import and the type generation to `package.json`:

```json
{
	"imports": { "#evals/*": "./evals/*" },
	"scripts": { "prepare": "asc sync" }
}
```

Add `.ascendo/+local/+types/**/*.d.ts` to `include` in `tsconfig.json`. Then write `evals/+config.ts`:

```ts
import { claude } from '@ascendo/adapter-claude';
import type { Config } from '@ascendo/core';
import { DRIZZLE } from '@ascendo/state-drizzle';

export default {
	harness: [claude()],
	database: DRIZZLE,
} satisfies Config;
```

If you skip `@ascendo/state-drizzle`, omit the `DRIZZLE` import and the `database` setting. The [Quickstart](https://ascendo.run/docs/quickstart/) also shows the Codex configuration.

### Write the First Case

Each case is a directory below `evals/+cases/`. Its path there is its ID. Write the first user message in `+prompt.md`:

```md
---
role: target
---

Explain this failing test and suggest a fix.

The test expects the total for three items at $4 each to be $12.
It got $7. The function returns `quantity + unitPrice`.
```

Write a grader in `+graders/`. A `.md` grader is a judge: a model grades the run against its rubric.

```md
PASS if the reply identifies addition as the cause and suggests
multiplying quantity by unit price. FAIL otherwise.
```

### Run the Evaluation

`asc` does not load `.env` files on its own. Rely on the native `--env-file` flag of the runner.

- Set `ANTHROPIC_API_KEY` or `CLAUDE_CODE_OAUTH_TOKEN` (via `claude setup-token`) for Claude Code. Plugin hooks can inherit `ANTHROPIC_API_KEY` by default. See [subprocess environment scrubbing](https://ascendo.run/docs/claude-code/#credentials) before you run a Plugin.
- Set `CODEX_API_KEY` for Codex.

```sh
asc run lite
```

`asc run lite` runs every case up to 3 times with your plugin and up to 3 times without it. It grades every run, then it gives a verdict for each role: whether your plugin improved, sustained, or regressed the score. It stops early once the verdict is known. Fix the cases until their runs pass and fail for the intended reasons.

Ascendo stores every run in `.ascendo/`. Your agent can investigate the transcripts there. A later `asc run` reuses the runs that your changes did not affect. Commit `.ascendo/` to let your teammates reuse them too. Read [what you share](https://ascendo.run/docs/cache-reuse/#share-the-cache-with-your-team) before you commit it to a public repository.

```sh
asc run full
asc pin set claude "<report-id>"  # Replace both IDs with those from your report.
```

`asc run full` continues from the stored runs. It checks each role for a verdict starting at the third attempt even if `lite` reached one earlier. `maxRuns` in `+config.ts` caps the total at 5 runs per case and side by default. The minimum allowed value is 3.

`asc pin set` retains the reviewed report as an immutable pin. Commit `.ascendo/+pins/` to share the snapshots and current selection. Use `asc pin list claude` to see the history and `asc pin set claude <report-id>` to restore an earlier reference. Every later `asc run` compares its results with the pin.

A failed grader requirement gives exit code 3. It takes precedence over a plugin regression against the pin (exit code 2). A stop or a run that ended with an error takes precedence over both (exit code 1). A report with such a run has no verdict. A grader can exceed `enforcement.plugin.maxFailureRate` even without a pin. If a requirement needs a missing pin, the evidence is unresolved (exit code 4) unless a higher-priority outcome applies.

## Ascendo via MCP

To let an agent run your suite, install `@ascendo/mcp` alongside `@ascendo/cli`. Configure your MCP host to launch `asc mcp` over stdio from the project root. Name the server `ascendo`. Pass the same credentials you use for the CLI through the server environment.

`run_suite` requires a client that supports [MCP Tasks](https://tasks.extensions.modelcontextprotocol.io/specification/2026-07-28/tasks). Otherwise, use `asc run lite` or `asc run full` in the terminal.

Only use trusted suites. Evaluations can incur charges. Ask your agent to list pending cases with `list_cases` or run the suite by passing these arguments to `run_suite`.

```json
{ "mode": "lite" }
```

The agent can read saved JSON reports without starting new sessions. Install `@ascendo/reporter-html` for standalone HTML reports. The interactive viewer also requires a client that supports [MCP Apps](https://apps.extensions.modelcontextprotocol.io/api/). Ask the agent to show a report. It calls `open_report` for one agent runtime and opens the viewer at its current pin.

See [Ascendo via MCP](https://ascendo.run/docs/mcp/) for the CLI equivalents, task progress, and cancellation.

## Update a Skill

Start with the Suite. Measure the current skill and its revision against the same Cases.

1. Add or revise Targets for the behavior you want. If the report marks a Target as [saturated](https://ascendo.run/docs/suite-design/#saturated-targets), set `role: canary` when the behavior is worth preserving. Then add a harder Target. Decide what improvement would justify the change.
2. Run `asc run lite` before editing the skill. Look for the expected failure in the transcript. A new or revised Case has no historical comparison. It can fail without a `REGRESSED` Verdict. If the skill already succeeds for the right reason, you may only need the new coverage.
3. Run `asc run full` on the unchanged skill. A Case with a new Role gets new Sessions by itself. Review the report and run `asc pin set <harness-id> <report-id>`. This Pin records the starting point even if the skill still fails the new Case.
4. Edit the skill and repeat `asc run lite` after each edit. Compare Plugin Runs with the Pin. Keep the Suite fixed. If you need to correct a Case, repeat steps 2 and 3 with the original skill.
5. When the candidate meets your criteria, run `asc run full --refresh all` once on the whole Suite. Check that fresh Runs support the improvement and that Canaries still hold. Resolve failed Grader requirements and any inconclusive evidence that affects the decision.
6. Run `asc pin set <harness-id> <report-id>` with the accepted confirmation report ID. Commit the updated Pin.

## Change the Model

Write full model IDs such as `claude-opus-5-6` in `+config.ts`. An alias such as `opus` moves to newer models without notice. Ascendo would then compare Runs of two models.

Run your unchanged plugin and Suite on a new model before you edit anything. Use `asc run full`. Canaries should stay `SUSTAINED`. Targets may improve a little. Pin that report first. Later comparisons then measure your edits instead of the model.

## Agent Skills

Ascendo comes bundled with Agent Skills for writing robust cases, designing an efficient suite, interpreting reports/results, and fixing failed commands. There are three supported installation paths: `pnpm`, Claude Code, and Codex.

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
