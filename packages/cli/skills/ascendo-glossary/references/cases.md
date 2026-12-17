# Cases

Each Case is a directory below `+cases/` holding a `+prompt.md`. Its path there is its ID (e.g., `tracker/search/stale`). Directories above it only serve as groups and pass nothing down. A directory cannot be both a Case and a group.

If you move a Case, its ID changes. Ascendo then runs it again. The report lists it under `changed` and does not compare it with the Pin.

| File          | Contents                                                                                                   |
| ------------- | ---------------------------------------------------------------------------------------------------------- |
| `+prompt.md`  | The first user message. The agent does not see the front matter.                                           |
| `+world.ts`   | The World. Optional.                                                                                       |
| `+workspace/` | The Workspace. Ascendo copies these files unchanged. A `+prompt.md` in here is just a file.                |
| `+graders/`   | The Graders. Each `.ts` or `.md` file directly inside is one Grader. Other files there are shared helpers. |

## Front Matter

`+prompt.md` accepts only these keys:

| Key                  | Value                                                                                                                                               |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `role`               | Required. `target` or `canary`.                                                                                                                     |
| `votes`              | Default Votes per Judge for this Case. Use a positive integer. Overrides `votes` in `+config.ts`.                                                   |
| `zeroOnFailure`      | Override the Suite default for zeroing the Run Score on failure.                                                                                    |
| `propagateOnFailure` | Override the Suite default for failing `asc run` on a failed Plugin check.                                                                          |
| `triggers`           | The skills and agents expected to fire. See [Triggers](#triggers).                                                                                  |
| `harness`            | IDs of the Agent Runtimes to run the Case. Default: every Agent Runtime in `+config.ts`.                                                            |
| `plugins`            | Plugins to load. Default: `plugins` in `+config.ts`.                                                                                                |
| `servers`            | Replaces the `servers` list from `+config.ts`.                                                                                                      |
| `after`              | The Turn to continue, written as `<conversation>/<turn>`.                                                                                           |
| `claude`, `codex`    | Settings for that Agent Runtime in this Case only (e.g., `{ claude: { maxTurns: 20 } }`). If you gave the Agent Runtime an `id`, use it as the key. |

A Case with `after` starts where its Turn left off. It uses the `plugins` and `servers` of the Turn and cannot set them itself. It also has no `+world.ts` or `+workspace/`.

## Triggers

`triggers` lists the skills and agents of your plugins that the Case expects to fire. Commands count as skills.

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

The report shows the Trigger counts beside the score. It flags the Case `MISSED` when a Trigger did not fire in every finished Plugin Run. Such Runs still count toward the Verdict. The Verdict measures what installing your plugin does. Dropping the Runs where the agent ignored your plugin would hide its failures and tilt the Verdict in its favor.

## Servers

- Give each Case no more servers than necessary. An edit to the catalog affects every Case that receives the Fake Server. A private handler edit affects only Generations and Recordings that ran it.
- If `servers` does not list a server of your plugin, the Run behaves as if the user never connected that server.
- If `servers` does not list a Fake Server, that server sees no calls and `db` has no database for it. A Grader that expects zero calls to it passes.

## Worlds

`+world.ts` default-exports a `World`. It holds the starting `rows` of each server by table and the `faults` of each server by Tool. A fault is an injected error.

- A Case has exactly one World. To test another start state, write another Case.
- Servers absent from the World start empty. The World cannot fill a view or a server outside the `servers` of the Case.
- If the World has rows, `+config.ts` needs a database adapter.
- A fault turns a Tool result into a Tool error. With `attempt`, only that numbered call in each Run fails. Without it, all of them do.
- A fault cannot depend on the input of the call.
