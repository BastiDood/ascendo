---
name: ascendo-glossary
description: Ascendo terms, Suite files, Verdict statistics, and pointers to the other Ascendo skills. Use when an Ascendo term needs a definition or when looking up a Suite file, a front matter key, a config key, or a formula.
---

# Ascendo Glossary

Use these terms to describe whether the plugin helps. Ascendo runs each Case with and without the plugin, grades every Run, and compares the two sides (a.k.a. "ablation"). Fake Servers stand in for the MCP servers the plugin talks to. The other Ascendo skills use the terms below exactly as defined here.

## Choose the CLI or MCP

Use the corresponding MCP tool when available. Follow its description and schemas. Otherwise, use the CLI. Call `ascendo:open_report` to show a saved report to the user in the interactive viewer. It exists only when `@ascendo/reporter-html` is installed. A client without MCP Apps shows only its text result. These tools operate on the project independently of the Fake Servers in the Suite.

| CLI                            | MCP Tool                  |
| ------------------------------ | ------------------------- |
| `asc sync`                     | `ascendo:sync_suite`      |
| `asc list`                     | `ascendo:list_cases`      |
| `asc run lite`, `asc run full` | `ascendo:run_suite`       |
| `asc pin list`                 | `ascendo:list_pins`       |
| `asc pin set`                  | `ascendo:set_pin`         |
| `asc clean <cleanup>`          | `ascendo:clean_artifacts` |
|                                | `ascendo:open_report`     |

## Terms

- **Suite**: the `evals/` directory with the Cases, Fake Servers, and settings.
- **Pending Case**: a Case that needs a new agent Session in either Condition. Use `asc list` or `ascendo:list_cases` to find Pending Cases.
- **Evidence**: what the Graders read of a stored Run: the transcript, the Fake Server databases, and the changed files.
- **Version Mismatch**: a Session or a Vote used a different Agent Runtime version. Ascendo can still reuse it.
- **Case**: one test. It has a prompt, a Role, and Graders. A Root Case has a start state. Any other Case names the Case before it in `after`. Its path below `+cases/` is its ID.
- **Root Case**: a Case without `after`. Only Cases with the same Root Case share replies.
- **Group**: a directory below `+cases/` that can hold Cases and other Groups. It can set Grader and Judge defaults for them.
- **Invocation**: one command of `asc` from its start to its report.
- **Attempt**: one execution of a Conversation with or without the plugin. It sends each message at most once. Its Cases share the replies before their own messages. Two Attempts never share a reply.
- **Run**: the graded result of one Case in one Attempt.
- **Counted Run** means a Completed Run or a Blocked Run of a Target. A Blocked Target scores zero. A Blocked Canary has no score.
- **Errored Run**: a Run whose last Session ended with an error. This includes a Session that reaches `maxTurns`. It is never a result. It fails `asc run` and leaves the report without a Verdict.
- **Baseline Runs** and **Plugin Runs**: the Runs without the plugin and those with it. The report calls the two sides "conditions".
- **Agent Runtime**: Claude Code or Codex. `+config.ts` and the report call it `harness`.
- **Role**: what a Case asks of the plugin. Set it with `role: target` or `role: canary` in `+prompt.md`. Each Role gets its own Verdict.
- **Target**: a Case where the plugin should help. It should score low without the plugin and high with it.
- **Saturated Target**: a Target whose Runs all pass in both Conditions. The plugin cannot improve it.
- **Canary**: a Case the agent reliably passes without the plugin. It checks that the plugin preserves that behavior. It runs without the plugin only after a Canary loses credit with it or when its own Grader requirement reads the Baseline.
- **Grader**: one check of a finished Run. It scores the Run from 0 to 1.
- **Judge**: a Markdown Grader with nullable Boolean Votes. A strict majority of `true` values scores 1. A `null` Vote means Unavailable. If it could change the majority, the Judge outcome is Unavailable.
- **Run Score**: the weighted mean of the Grader scores of a Run. A failed Grader with `zeroOnFailure` sets it to zero. A completed Run passes only with a score of 1.
- **Reliability** describes how often at least one of `k` Runs passes (`pass@k`) and how often all `k` pass (`pass^k`). Each Case uses all its Counted Runs in each Condition.
- **Enforcement Policy** applies Grader requirements to the final results of each Case. Its findings affect the exit code and reporter advisories. They never request another Attempt.
- **Grader requirements** apply to each Case. Choose `enforcement.plugin.minPassRate` or `enforcement.plugin.maxFailureRate`. Add `enforcement.plugin.minResolutionRate` to require enough known outcomes. Fail and Unresolved both block `asc run`.
- **Change**: the signed difference between a value and its reference. Read a Change of `-5%` in mean score or pass rate as a decrease of 5 percentage points.
- **Drop**: the nonnegative magnitude of a decrease. A Change of `-5%` gives a Drop of `5%`. A zero or positive Change gives a Drop of zero.
- **Plugin Effect**: the Change from Baseline to Plugin in the same report.
- **Changes Since Pin**: the Change from the Pin to the current report for the same Condition or Plugin Effect.
- **Verdict**: the result for each Role (`IMPROVED`, `SUSTAINED`, `REGRESSED`, or `INCONCLUSIVE`).
- **Scheduler**: the part of `asc run` that requests one Attempt in `lite` or three together in `full`. Each undecided Role then gets one more Attempt of all its Cases at a time. The limit is 3 in `lite` and `maxRuns` (default 5) in `full`.
- **Selective Confirmation** means collecting extra Runs only for Cases whose earlier results suggest a failure. The Scheduler gives every Case of a Role the same number of Attempts. If you investigate a suspected failure separately, keep those results out of the original estimate of the gain.
- **Fake Server**: a stand-in for one MCP server. It lives in `+servers/<server>/` and answers from its own SQLite database.
- **Tool**: one MCP tool in a Fake Server. Its directory holds a manifest and a handler.
- **Resource**: content that a Fake Server serves at an MCP URI. It can come from a fixture or depend on the current Session.
- **World**: the data each Fake Server starts with in a Case, plus any injected errors.
- **Workspace**: the files in the working directory of the agent when a Run starts.
- **Conversation**: a Root Case with every Case that follows it through `after`. Each Case adds one message.
- **Session**: the answer of the agent to one message. A Judge Vote is a Session of its own.
- **Blocked Run**: a Run that a Grader with `blockOnFailure` ended at an earlier message after a confirmed failure. A Blocked Target scores 0. A Blocked Canary has no score. A Blocked Plugin Run also fails `asc run`. An Unavailable prerequisite leaves later Runs unscored and Unresolved.
- **Trigger**: a skill or agent of the plugin that a Session fired or a plugin file that a tool call named. A Case can list the ones it expects from its own message.
- **Pin**: the saved score tallies of a complete `full` report in `.ascendo/+pins/`. Every later `asc run` compares its new Attempts with the current Pin of each Agent Runtime.
- **Reuse**: Ascendo keeps stored Sessions until something that they used changes. Ascendo tracks each plugin file on its own. An edit of one reruns the Plugin Condition of each Case that ever used it or declares it in `triggers`.
- **Always-Loaded Files**: the files and front matter of a plugin that count as read in every Run that loads it. An edit of one reruns every Case that loads the plugin. These include skill descriptions and manifests. See the reference for each Agent Runtime.
- **Pessimized Run**: a Run where Ascendo could not tell which plugin files the agent may have used. Changing any file in that plugin prevents reuse.
- **Disclosed Run**: a Run that Ascendo reuses on the assumption that `dangerouslyDeclaredReads` lists every file a program can read. Each **Disclosure** identifies the plugin. If a prompt, tool call, or output references a program, the Disclosure includes the program and the relevant text.

## Suite Files

Ascendo fixes every name that starts with `+`. You choose all other names. Ascendo ignores files and directories whose names start with `_`. Other files can still import them.

- [Lay out a Case and set its front matter, World, and servers.](./references/cases.md)
- [Write a code Grader, use a preset, or write a Judge.](./references/graders.md)
- [Define a Fake Server and its database, Tools, and Resources.](./references/mcp.md)
- [Let a Case follow another one, and read what each Run did at the earlier messages.](./references/conversations.md)
- [Set `+config.ts` and the project files around a Suite.](./references/config.md)
- [Share stored Runs with a team and explain what stays on each machine.](./references/sharing.md)

## Agent Runtimes

Each Agent Runtime has its own settings, Trigger rules, and gotchas:

- [Claude Code](./references/claude-code.md)
- [Codex](./references/codex.md)

Read the reference of every Agent Runtime in `+config.ts` before you write prompts, Triggers, or tool Graders.

## Statistics

[The statistics reference](./references/statistics.md) documents every formula: Grader requirements, the Verdict evidence, the interval, the Pin comparison, reused Runs, and Judge votes.

## Skills

- Set up Ascendo in a project with `Skill(ascendo-quickstart)`.
- Add or change one Case with `Skill(ascendo-write-case)`.
- Read a report and decide the next change with `Skill(ascendo-triage-report)`.
- Plan or review a Suite for discrimination and decisive Verdicts with `Skill(ascendo-eval-suite-designs)`.
- Structure a plugin so that edits rerun few Cases with `Skill(ascendo-reuse-friendly-plugin-layouts)`.
- Fix a failing `asc` command with `Skill(ascendo-troubleshooting)`.
- Check transcripts, logs, and reports for private data before sharing them with `Skill(ascendo-privacy-check)`.
