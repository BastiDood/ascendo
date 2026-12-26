# Cases

Each Case is a directory below `+cases/` holding a `+prompt.md`. Its path there is its ID (e.g., `tracker/search/stale`). The directories that contain Cases are Groups. A directory cannot be both a Case and a Group.

If you move a Case, its ID changes. Ascendo then runs it again. The report lists it under `changed` and does not compare it with the Pin.

| File          | Contents                                                                                                                             |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `+prompt.md`  | One user message. The agent does not see the front matter.                                                                           |
| `+world.ts`   | The World. Optional. Only a root Case can have one.                                                                                  |
| `+workspace/` | The Workspace. Optional. Only a root Case can have one. Ascendo copies these files unchanged. A `+prompt.md` in here is just a file. |
| `+graders/`   | At least one Grader. Each `.ts` or `.md` file directly inside is one Grader. Other files there are shared helpers.                   |

Do not edit the files in `+workspace/` while `asc run` or an evaluation Task runs. Ascendo reads the Suite first and copies the Workspace of a Case later, right before the Case needs it. If the files changed in between, the Invocation stops and asks you to run it again. An edit after the copy has no effect until the next Invocation.

## Group Defaults

Put `+config.ts` in a Group directory to set defaults for its Cases and nested Groups. The Group must contain at least one public Case at any depth. Default-export an object with `grader` for scoring and enforcement defaults, and `judge` for the Vote count. For example, `evals/+cases/tracker/+config.ts` can set `export default { judge: { votes: 5 } };`.

Each omitted key inherits from the immediate parent. Top-level Groups and Cases inherit from the Suite. Set a key in Case front matter to override the inherited default. This also applies to Cases with `after`. Use `zeroOnFailure: false` to disable zeroing. Set an enforcement leaf to `null` to clear only that inherited requirement.

## Front Matter

`+prompt.md` accepts only these keys:

| Key                                             | Value                                                                                                              |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `role`                                          | Required. `target` or `canary`.                                                                                    |
| `judge.votes`                                   | Override the inherited number of Votes per Judge. Use a positive integer.                                          |
| `grader.zeroOnFailure`                          | Override the inherited setting for zeroing the Run Score on failure.                                               |
| `grader.blockOnFailure`                         | Override the inherited setting for ending a Conversation on failure. Defaults to `false`.                          |
| `grader.enforcement.plugin.minPassRate`         | Set a minimum pass rate instead of a maximum failure rate.                                                         |
| `grader.enforcement.plugin.minResolutionRate`   | Require a minimum share of Resolved outcomes.                                                                      |
| `grader.enforcement.plugin.maxFailureRate`      | Set an absolute failure limit for each Grader in this Case. Use `null` to clear this inherited requirement.        |
| `grader.enforcement.baseline.minPassRateChange` | Set the minimum Plugin-minus-Baseline pass-rate change. Use `null` to clear this requirement.                      |
| `grader.enforcement.pin.maxPassRateDrop`        | Set the maximum decrease in Grader pass rate from the matched pinned Plugin. Use `null` to clear this requirement. |
| `grader.enforcement.pin.maxEffectDrop`          | Set the maximum decrease in Plugin Effect from the Pin. Use `null` to clear this requirement.                      |
| `triggers`                                      | The skills and agents expected to fire. See [Triggers](#triggers).                                                 |
| `harness`                                       | A nonempty map of Agent Runtime IDs to settings. Omit `harness` to run the Case on every configured Agent Runtime. |
| `session.plugins`                               | Plugins to load. Default: `session.plugins` in `+config.ts`.                                                       |
| `session.servers`                               | Replaces the `session.servers` list from `+config.ts`.                                                             |
| `after`                                         | The ID of the Case whose reply this message answers. See [Conversations](./conversations.md).                      |

Use the IDs from `+config.ts`. An unknown ID stops the Invocation. To select only Claude Code with its configured settings, use `harness: { claude: {} }`.

This Case selects both Agent Runtimes. It limits Claude Code to 20 turns and keeps the Codex settings from `+config.ts`. Each Judge casts five Votes. Every Grader must pass every Plugin Run and match or exceed its Baseline pass rate.

```yaml
role: target
harness:
  claude:
    maxTurns: 20
  codex: {}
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

A Case with `after` starts where the reply before it left off. It uses the `session.plugins` and `session.servers` of its root Case and cannot set them itself. It also has no `+world.ts` or `+workspace/`.

## Triggers

`triggers` lists the skills and agents of your plugins that the agent should fire in response to this prompt. Commands count as skills.

| Declaration         | Meaning                                                  |
| ------------------- | -------------------------------------------------------- |
| `skills` with names | These skills should fire. Any other skill is unexpected. |
| `skills: []`        | No skill should fire.                                    |
| `skills` omitted    | Skills are not checked. The report flags none of them.   |

`agents` follows the same rules on its own. Omit `triggers` to check neither.

Declare each Trigger on the Case whose message should cause it. The next Case starts with the skills that are already loaded. List a skill there only when its own prompt should fire the skill again.

Suppose a review Case expects the `probe` plugin to triage an issue and delegate the review. Declare both the skill and the agent in the Case front matter.

```yaml
triggers:
  skills:
    - plugin: probe
      name: triage
  agents:
    - plugin: probe
      name: code-reviewer
```

Triggers and Graders act at different times:

1. **Before any Run:** Ascendo looks up every Trigger. `asc run` stops with an error if the plugin of a Trigger is not loaded or has no skill or agent by that name.
2. **During each Plugin Run:** Ascendo records which skills and agents fired. Baseline Runs cannot fire them because they run without your plugin.
3. **After each Run:** the Graders score the final state on both sides.

The report shows the Trigger counts beside the score. A Run where a Trigger did not fire still counts toward the Verdict. The Verdict measures what installing your plugin does. Dropping the Runs where the agent ignored your plugin would hide its failures and tilt the Verdict in its favor.

## Servers

- Give each Case no more servers than necessary. An edit to the catalog affects every Case that receives the Fake Server. A private handler edit affects only the messages whose Sessions ran it.
- If `session.servers` does not list a server of your plugin, the Run behaves as if the user never connected that server.
- If `session.servers` does not list a Fake Server, that server sees no calls and `db` has no database for it. A Grader that expects zero calls to it passes.

## Worlds

`+world.ts` default-exports a `World`. It holds the starting `rows` of each server by table and the `faults` of each server by Tool. A fault is an injected error.

- A Case has exactly one World. To test another start state, write another Case.
- Servers absent from the World start empty. The World cannot fill a view or a server outside the `session.servers` of the Case.
- If the World has rows, `+config.ts` needs a database adapter.
- A fault turns a Tool result into a Tool error. With `attempt`, only that numbered call fails. Without it, all of them do. Ascendo counts the calls again at each message. In a Conversation, the numbered call can thus fail once per message.
- A fault cannot depend on the input of the call.
