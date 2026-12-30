# Cases

Each Case is a directory below `+cases/` holding a `+prompt.md`. Its path there is its ID (e.g., `tracker/search/stale`). The directories that contain Cases are Groups. A directory cannot be both a Case and a Group.

If you move a Case, its ID changes. Ascendo then runs it again. The report lists it under `changed` and does not compare it with the Pin.

| File          | Contents                                                                                                                             |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `+prompt.md`  | One user message. The agent does not see the front matter.                                                                           |
| `+world.ts`   | The World. Optional. Only a Root Case can have one.                                                                                  |
| `+workspace/` | The Workspace. Optional. Only a Root Case can have one. Ascendo copies these files unchanged. A `+prompt.md` in here is just a file. |
| `+graders/`   | At least one Grader. Each `.ts` or `.md` file directly inside is one Grader. Other files there are shared helpers.                   |

Do not edit the files in `+workspace/` while `asc run` or an evaluation Task runs. Ascendo reads the Suite first and copies the Workspace of a Case later, right before the Case needs it. If the files changed in between, the Invocation stops and asks you to run it again. An edit after the copy has no effect until the next Invocation.

## Group Defaults

Put `+config.ts` in a Group directory to set defaults for its Cases and nested Groups. The Group must contain at least one public Case at any depth. Default-export an object with `grader` for scoring and enforcement defaults, and `judge` for the Vote count. For example, `evals/+cases/tracker/+config.ts` can set `export default { judge: { votes: 5 } };`.

Each omitted key inherits from the immediate parent. Top-level Groups and Cases inherit from the Suite. Set a key in Case front matter to override the inherited default. This also applies to Cases with `after`. Use `zeroOnFailure: false` to disable zeroing. Set an enforcement leaf to `null` to clear only that inherited requirement.

## Front Matter

`+prompt.md` accepts only these keys:

| Key                                             | Value                                                                                                              |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `role`                                          | Required. `target` or `canary`. A change starts new Sessions for this Case and the Cases after it.                 |
| `judge.votes`                                   | Override the inherited number of Votes per Judge. Use a positive integer.                                          |
| `grader.zeroOnFailure`                          | Override the inherited setting for zeroing the Run Score on failure.                                               |
| `grader.blockOnFailure`                         | Override the inherited setting for ending a Conversation on failure. Defaults to `false`.                          |
| `grader.enforcement.plugin.minPassRate`         | Set a minimum pass rate instead of a maximum failure rate.                                                         |
| `grader.enforcement.plugin.minResolutionRate`   | Require a minimum share of Resolved outcomes.                                                                      |
| `grader.enforcement.plugin.maxFailureRate`      | Set an absolute failure limit for each Grader in this Case. Use `null` to clear this inherited requirement.        |
| `grader.enforcement.baseline.minPassRateChange` | Set the minimum Plugin-minus-Baseline pass-rate change. Use `null` to clear this requirement.                      |
| `grader.enforcement.pin.maxPassRateDrop`        | Set the maximum decrease in Grader pass rate from the matched pinned Plugin. Use `null` to clear this requirement. |
| `grader.enforcement.pin.maxEffectDrop`          | Set the maximum decrease in Plugin Effect from the Pin. Use `null` to clear this requirement.                      |
| `triggers`                                      | The skills, agents, and files to expect. See [Triggers](#triggers).                                                |
| `harness`                                       | Settings to override for each Agent Runtime by its ID.                                                             |
| `session.plugins`                               | Plugins to load. Default: `session.plugins` in `+config.ts`.                                                       |
| `session.servers`                               | Replaces the `session.servers` list from `+config.ts`.                                                             |
| `after`                                         | The ID of the Case whose reply this message answers. See [Conversations](./conversations.md).                      |

Every Case runs on every Agent Runtime in `+config.ts`. `harness` only overrides settings. An Agent Runtime that you leave out keeps its own. An unknown ID stops the Invocation.

This Case limits Claude Code to 20 turns. Each Judge casts five Votes. Every Grader must pass every Plugin Run and match or exceed its Baseline pass rate.

```yaml
role: target
harness:
  claude:
    maxTurns: 20
judge:
  votes: 5
grader:
  enforcement:
    plugin:
      maxFailureRate:
        failures: 0
        per: 1
    baseline:
      minPassRateChange:
        passes: 0
        per: 1
```

A Case with `after` starts where the reply before it left off. It uses the `session.plugins` and `session.servers` of its Root Case and cannot set them itself. It also has no `+world.ts` or `+workspace/`.

## Triggers

`triggers` lists the skills and agents of your plugins that the agent should fire in response to this prompt. It also lists the plugin files that the agent should open, such as a reference file of a skill.

| Declaration         | Meaning                                                  |
| ------------------- | -------------------------------------------------------- |
| `skills` with names | These skills should fire. Any other skill is unexpected. |
| `skills: []`        | No skill should fire.                                    |
| `skills` omitted    | Skills are not checked. The report flags none of them.   |

`agents` and `files` follow the same rules on their own. Omit `triggers` to check none of them.

A declaration also protects reuse. An edit of a declared skill, agent, or file always reruns the Case. Declare everything that the Case is meant to exercise. Without it, a file that only some Runs read can be missed after an edit.

Each entry of `files` has a `plugin` and a `path`:

- `path` is a pattern in the syntax of `.gitignore`. It starts at the root of that plugin. Letter case matters.
- If several files match, the Trigger fires when a tool call includes the path to any one of them. `skills/triage/**` reruns the Case after an edit of any reference file of the skill.
- List a `SKILL.md` or an agent under `skills` or `agents` instead. A pattern skips what the Agent Runtime invokes by name.
- A file counts when a tool call gives its path. Ascendo may miss a file if the agent uses a directory, a glob, or a relative path after `cd`. A missed Trigger does not prove that the agent skipped the file.
- A file other than Markdown counts as a program. Ascendo assumes that it can read every loaded plugin. Listing one thus reruns the Case after any plugin edit unless [`dangerouslyDeclaredReads`](./config.md#declared-reads) covers it. A pattern that matches such a file does the same.
- Leave out the files of the Workspace. An edit there always reruns the Case. Use a Grader with `read('policy.md')` to check whether the agent read one.

Declare each Trigger on the Case whose message should cause it. The next Case starts with the skills that are already loaded. List a skill there only when its own prompt should fire the skill again.

Suppose a review Case expects the `probe` plugin to triage an issue with its label reference and to delegate the review. Declare the skill, the agent, and the file in the Case front matter.

```yaml
triggers:
  skills:
    - plugin: probe
      name: triage
  agents:
    - plugin: probe
      name: code-reviewer
  files:
    - plugin: probe
      path: skills/triage/references/labels.md
```

Triggers and Graders act at different times:

1. **Before any Run:** Ascendo looks up every Trigger. `asc run` stops with an error if the Case does not load the plugin of a Trigger or if no configured Agent Runtime finds a match in it. An Agent Runtime without a match leaves the Trigger out of its report.
2. **During each Plugin Run:** Ascendo records which skills and agents fired and which plugin files the tool calls named. Baseline Runs lack your plugin. They cannot fire a Trigger.
3. **After each Run:** the Graders score the final state on both sides.

The report shows the Trigger counts beside the score. A Run where a Trigger did not fire still counts toward the Verdict. The Verdict measures what installing your plugin does. Dropping the Runs where the agent ignored your plugin would hide its failures and tilt the Verdict in its favor.

## Servers

- Give each Case no more servers than necessary. An edit to the catalog affects every Case that receives the Fake Server. A private handler edit affects only the messages whose Sessions ran it and the messages after them.
- If `session.servers` does not list a server of your plugin, the Run behaves as if the user never connected that server.
- If `session.servers` does not list a Fake Server, that server sees no calls and `db` has no database for it. A Grader that expects zero calls to it passes.

## Worlds

`+world.ts` default-exports a `World`. It holds the starting `rows` of each server by table and the `faults` of each server by Tool. A fault is an injected error.

- A Case has exactly one World. To test another start state, write another Case.
- Servers absent from the World start empty. The World cannot fill a view or a server outside the `session.servers` of the Case.
- If the World has rows, `+config.ts` needs a database adapter.
- A fault turns a Tool result into a Tool error. With `attempt`, only that numbered call fails. Without it, all of them do. Ascendo counts the calls again at each message. In a Conversation, the numbered call can thus fail once per message.
- A fault cannot depend on the input of the call.
