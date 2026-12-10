# Pins

A Pin saves the score tallies of a report as the reference. `asc pin` picks the newest complete `full` report of the whole Suite. `asc pin <id>` picks the one whose ID starts with `<id>`. A `lite` result, one that stopped early, or one covering only some Cases cannot be pinned. Each Agent Runtime has its own Pin in `.ascendo/pins/`. Commit `.ascendo/pins/` after each `asc pin` so that CI compares with the same reference.

## Comparisons

Every `asc run` compares the Plugin Runs with their pinned counterparts. That comparison decides the exit code. The Baseline Runs get the same treatment. Their comparison shows what an update of the Agent Runtime changed on its own and does not affect the exit code.

| Exit Code | Meaning                                                                                      | What to Do                                                      |
| --------- | -------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `130`     | Ctrl+C interrupted the `asc run`. This code wins over every other code.                      | Run again.                                                      |
| `2`       | The Plugin Runs of a Role `REGRESSED` against the Pin.                                       | Read the Cases with the largest drop. Revert or fix the plugin. |
| `1`       | An Agent Runtime stopped early, a command failed, or the `asc run` conflicts with the Pin.   | Read the error or the conflict that `asc run` printed.          |
| `0`       | Anything else. A Run that fails its Graders is a result. It is not a failure of the command. | Nothing.                                                        |

If a Case was redefined since the Pin, Ascendo skips the comparison for it and lists it under `changed`. The definition of a Case covers its prompt and settings, its start state, its plugins, its Fake Servers, its `+graders/`, and the settings of each Judge.

## Conflicts

A Case conflicts with the Pin when both its definition and a plugin file its pinned Runs read have changed. Ascendo then cannot tell what your plugin edit did to that Case. `asc run` exits with 1 and `asc pin` refuses to write a Pin.

To keep both comparisons, resolve the conflict in this order:

1. Restore the pinned version of the plugin.
2. Run `asc run full` and `asc pin` to pin the changed Cases.
3. Apply your plugin edit again and compare with the new Pin.

To accept a new reference without a comparison, delete `.ascendo/pins/<harness>.json` and run `asc pin`.

If your Suite imports a file from your plugin, every edit to it changes both at once. The conflict message names the path. If only the Suite needs it, list it in `.ascignore`. If the plugin needs it, remove the import from the Suite.
