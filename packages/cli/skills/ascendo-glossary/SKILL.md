---
name: ascendo-glossary
description: Ascendo terms, Suite files, Verdict statistics, and pointers to the other Ascendo skills. Use when an Ascendo term needs a definition or when looking up a Suite file, a front matter key, a config key, or a formula.
---

# Ascendo Glossary

Use these terms to describe whether the plugin helps. Ascendo runs each Case with and without the plugin, grades every Run, and compares the two sides (a.k.a. "ablation"). Fake Servers stand in for the MCP servers the plugin talks to. The other Ascendo skills use the terms below exactly as defined here.

## Choose the CLI or MCP

Use the corresponding MCP tool when available. Follow its description and schemas. Otherwise use the CLI. Call `ascendo:open_report` to show a saved report to the user in the interactive viewer. It exists only when `@ascendo/reporter-html` is installed. A client without MCP Apps shows only its text result. These tools operate on the project independently of the Fake Servers in the Suite.

| CLI                            | MCP Tool                  |
| ------------------------------ | ------------------------- |
| `asc sync`                     | `ascendo:sync_suite`      |
| `asc list`                     | `ascendo:list_cases`      |
| `asc run lite`, `asc run full` | `ascendo:run_suite`       |
| `asc pin list`                 | `ascendo:list_pins`       |
| `asc pin set`                  | `ascendo:set_pin`         |
| `asc clean`                    | `ascendo:clean_artifacts` |
| None                           | `ascendo:open_report`     |

## Terms

- **Suite**: the `evals/` directory with the Cases, Fake Servers, and settings.
- **Pending Case**: a Case that needs a new agent Session in either Condition. Use `asc list` or `ascendo:list_cases` to find Pending Cases.
- **Invalid Generation**: a group of stored Attempts or a Recording that no longer meets the rules for reuse. Ascendo can still reuse another Generation.
- **Version Mismatch**: a Session, continued Turn, or Vote used a different Agent Runtime version. Ascendo can still reuse it.
- **Case**: one test. It has a prompt, a Role, a start state, and Graders. Its path below `+cases/` is its ID.
- **Group**: a directory below `+cases/` that can hold Cases and other Groups. It can set Grader and Judge defaults for them.
- **Invocation**: one command of `asc` from its start to its report.
- **Run**: one attempt by the agent at a Case. Ascendo runs each Case several times with the plugin and several times without it.
- **Baseline Runs** and **Plugin Runs**: the Runs without the plugin and those with it. The report calls the two sides "conditions".
- **Agent Runtime**: Claude Code or Codex. `+config.ts` and the report call it `harness`.
- **Role**: what a Case asks of the plugin. Set it with `role: target` or `role: canary` in `+prompt.md`. Each Role gets its own Verdict.
- **Target**: a Case where the plugin should help. It should score low without the plugin and high with it.
- **Canary**: a Case the agent reliably passes without the plugin. It checks that the plugin preserves that behavior.
- **Grader**: one check of a finished Run. It scores the Run from 0 to 1.
- **Judge**: a Markdown Grader that scores 1 when a majority of model votes are `PASS`.
- **Run Score**: the weighted mean of the Grader scores of a Run. A failed Grader with `zeroOnFailure` sets it to zero. A completed Run passes only with a score of 1.
- **Failure Limit**: `enforcement.maxFailureRate` sets the largest allowed fraction of Plugin Attempts on which one Grader can score below 1 in one Case. Exceeding it fails `asc run` even if the Role improved.
- **Change**: the signed difference between a value and its reference. Read a Change of `-5%` in mean score or pass rate as a decrease of 5 percentage points.
- **Drop**: the nonnegative magnitude of a decrease. A Change of `-5%` gives a Drop of `5%`. A zero or positive Change gives a Drop of zero.
- **Plugin Effect**: the Change from Baseline to Plugin in the same report.
- **Changes Since Pin**: the Change from the Pin to the current report for the same Condition or Plugin Effect.
- **Verdict**: the result for each Role (`IMPROVED`, `SUSTAINED`, `REGRESSED`, or `INCONCLUSIVE`).
- **Wave**: a batch that gives every Case of a Role the same number of new Runs on both sides. `asc run lite` performs one Wave and `asc run full` can add a second.
- **Selective Confirmation** means collecting extra Runs only for Cases whose earlier results suggest a failure. Ascendo sizes Waves by Role. If you investigate a suspected failure separately, keep those results out of the original estimate of the gain.
- **Fake Server**: a stand-in for one MCP server. It lives in `+servers/<server>/` and answers from its own SQLite database.
- **Tool**: one MCP tool in a Fake Server. Its directory holds a manifest and a handler.
- **Resource**: content that a Fake Server serves at an MCP URI. It can come from a fixture or depend on the current Session.
- **World**: the data each Fake Server starts with in a Case, plus any injected errors.
- **Workspace**: the files in the working directory of the agent when a Run starts.
- **Conversation**: earlier user messages for a Case to continue from. Each message is a **Turn**.
- **Turn Assertion**: an optional Grader on a Recording. Every declared assertion must pass before a descendant can resume it.
- **Recording**: the history, Workspace, and Fake Server databases a Turn leaves for its continuations. Each Agent Runtime records the Baseline and Plugin Conditions separately.
- **Trigger**: a skill or agent of the plugin expected to fire in a Case.
- **Pin**: the saved score tallies of a complete `full` report in `.ascendo/+pins/`. Every later `asc run` compares its results with the current Pin of each Agent Runtime.
- **Excerpt**: a piece of the plugin that Ascendo tracks on its own. A `SKILL.md`, a slash command, or a subagent file has two: its front matter and its body. Every other file is one Excerpt. An edit to an Excerpt reruns only the Cases whose Runs read it.
- **Always-Loaded Files**: the Excerpts of the plugin that reach every Run even when no skill fires. These are the descriptions, the manifests, and the other files that the Agent Runtime reads on its own. The reference of each Agent Runtime lists them. Every other file reaches a Run only when a name or a tool call loads it.
- **Pessimized Run**: a Run where Ascendo could not tell which files of a plugin the agent read. Ascendo then assumes the agent read all of them.
- **Disclosed Run**: a Run whose prompt, tool call, or tool output named a script that `dangerouslyDeclaredReads` in `+config.ts` declares. Ascendo trusted the declaration of what the script reads. Each such Run carries a **Disclosure**: the plugin, the scripts, and the tool call or line of output that named them.

## Suite Files

Ascendo fixes every name that starts with `+`. You choose all other names. Ascendo ignores files and directories whose names start with `_`. Other files can still import them.

- [Lay out a Case and set its front matter, World, and servers.](./references/cases.md)
- [Write a code Grader, use a preset, or write a Judge.](./references/graders.md)
- [Define a Fake Server and its database, Tools, and Resources.](./references/mcp.md)
- [Set up a Conversation and verify the recorded history before interpreting a continuation.](./references/conversations.md)
- [Set `+config.ts` and the project files around a Suite.](./references/config.md)
- [Share stored Runs with a team and explain what stays on each machine.](./references/sharing.md)

## Agent Runtimes

Each Agent Runtime has its own settings, Trigger rules, and gotchas:

- [Claude Code](./references/claude-code.md)
- [Codex](./references/codex.md)

Read the reference of every Agent Runtime in `+config.ts` before you write prompts, Triggers, or tool Graders.

## Statistics

[The statistics reference](./references/statistics.md) documents every formula: the Verdict test, the interval, `detectable`, the Waves, the Pin comparison, reused Runs, and Judge votes.

## Skills

- Set up Ascendo in a project with `Skill(ascendo-quickstart)`.
- Add or change one Case with `Skill(ascendo-write-case)`.
- Read a report and decide the next change with `Skill(ascendo-triage-report)`.
- Plan or review a Suite for discrimination and power with `Skill(ascendo-eval-suite-designs)`.
- Structure a plugin so that edits rerun few Cases with `Skill(ascendo-reuse-friendly-plugin-layouts)`.
- Fix a failing `asc` command with `Skill(ascendo-troubleshooting)`.
- Check transcripts, logs, and reports for private data before sharing them with `Skill(ascendo-privacy-check)`.
