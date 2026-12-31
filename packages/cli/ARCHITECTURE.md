# The `asc` Command

The current directory anchors all paths. Options select inputs, scope, and output policy. They cannot override Suite settings. Help and command discovery must work without loading a Suite or optional integrations. Node `^26.5.0` supplies text imports and the dependency tracking primitives. Suite discovery needs `--experimental-import-text`.

## Commands

| Command                      | Effect                                                                                                                                                         |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `asc mcp`                    | Start the optional Ascendo MCP server over stdio.                                                                                                              |
| `asc list [globs...]`        | Lists each Pending Case in the selection.                                                                                                                      |
| `asc run lite [globs...]`    | Runs the selected Cases until each Role has its Verdict or 3 Attempts.                                                                                         |
| `asc run full [globs...]`    | Checks each Role for a Verdict from the third Attempt through `maxRuns`.                                                                                       |
| `asc pin set <harness> [id]` | Selects a retained Pin or retains and selects an eligible local report by ID or unique prefix. Omit the ID for the latest eligible local report by start time. |
| `asc pin list <harness>`     | Lists evaluation times and full report IDs in chronological order. Marks the current Pin.                                                                      |
| `asc sync`                   | Writes the generated types of the Fake Servers and the Git setup of `.ascendo/`.                                                                               |
| `asc clean list`             | Lists what each cleanup would free and what the User would lose. It deletes nothing.                                                                           |
| `asc clean logs`             | Deletes the reports, their HTML pages, the raw logs, and the leftovers of interrupted writes.                                                                  |
| `asc clean unused`           | Deletes the Sessions that the current Suite cannot reach.                                                                                                      |
| `asc clean superseded`       | Deletes every Session that the next Invocation would not reuse.                                                                                                |
| `asc clean transcripts`      | Deletes the Evidence and the Resume Data of every Session. The results stay.                                                                                   |

Each Runner command passes the current directory to the Runner as the project root. Put options after the complete command path. For example, `asc run lite --suite checks --marketplace plugins --refresh plugin tracker` selects the Group `tracker`. `Ctrl+C` aborts the Invocation. A second `Ctrl+C` ends the process as usual.

`--suite <dir>` names the Suite and defaults to `./evals`. `--marketplace <dir>` names the Plugin Source and defaults to the current directory. Both apply to `run`, `list`, `clean list`, `clean unused`, and `clean superseded`. Only `--suite` applies to `sync`. Neither applies to `pin` or `mcp`. A command rejects an explicit option that does not apply to it.

`--refresh <scope>` replaces the stored Attempts of the selected Cases. It also replaces the earlier replies of a Conversation that these Cases continue. The scopes `baseline` and `plugin` replace Chains in the named Condition. The scope `all` replaces Chains in both Conditions. Without `--refresh` the Invocation reuses what still holds.

An omitted glob selects the whole Suite. An unmatched glob fails the Invocation. Subsets and both Modes can reuse each other's Runs. Only a whole-Suite `full` report can become a Pin.

`asc sync --share <level>` selects `pins`, `results`, or `transcripts` (default). The project can persist the choice in `prepare` because each sync rewrites it. `asc clean` alone shows help. Its deletion commands do not ask for confirmation. A commit can propagate the loss of shared Sessions.

## Output and Optional Packages

`asc list` writes one Pending Case ID per line in Suite order. An empty selection of Pending Cases succeeds silently. Each terminal report gives an eight-character ID prefix for `asc pin set`. A Pin that mixes Harness versions warrants a warning.

`asc run` writes Run outcomes to standard output. Standard error carries Pin conflicts and the planned Run count across all Harnesses. Announce the initial total and each change immediately. A busy Conversation can delay the next outcome.

Missing `@ascendo/reporter-html` leaves terminal reporting available. A broken installed renderer must fail before paid Sessions start. HTML pages use the JSON basename at whole-second precision under `.ascendo/+local/+html/+harnesses/<harness>/`. Missing `@ascendo/mcp` prevents `asc mcp` itself. Diagnostics go to standard error so standard output remains a valid protocol stream.

## Exit Codes

The first matching row across all Harnesses decides the exit code. The report keeps every finding.

| Code  | Meaning                                                                                            |
| ----- | -------------------------------------------------------------------------------------------------- |
| `130` | `Ctrl+C` interrupted the Invocation.                                                               |
| `1`   | A command failed, a stop ended a Harness, or a Run is Errored.                                     |
| `3`   | A Grader requirement failed or a Plugin Run was Blocked. Absolute Plugin failure limits count too. |
| `2`   | A Role of the Plugin Condition is `REGRESSED` against the Pin.                                     |
| `4`   | Required Grader Evidence is Unresolved or a selected Case has no Counted Plugin Run.               |
| `5`   | A Pin conflict remains.                                                                            |
| `0`   | None of the above.                                                                                 |

The checks apply to both Modes and to subsets. A failed Grader or a Blocked Run in the Baseline Condition alone never changes the exit code.
