# The `asc` Command

This package is the command line of Ascendo. It resolves paths relative to the current directory, parses arguments, and renders the reports of the Runner. It holds no rule of its own about Cases, Runs, or Verdicts.

Command registration and help load no Ascendo package. Each action loads the Runner operation and presentation it needs.

Node.js 26.5.0 is the first release with both text imports and the Map methods used to record Suite dependencies. The supported range is `^26.5.0`. The launcher enables Node's `--experimental-import-text` flag for Suite discovery. A process that calls the Runner directly must enable the same flag to import SQL and Markdown.

## Commands

| Command                      | Effect                                                                                                                                                         |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `asc mcp`                    | Start the optional Ascendo MCP server over stdio.                                                                                                              |
| `asc list [globs...]`        | Lists each Pending Case in the selection.                                                                                                                      |
| `asc run lite [globs...]`    | Runs the First Wave of the selected Cases.                                                                                                                     |
| `asc run full [globs...]`    | Runs both Waves of the selected Cases.                                                                                                                         |
| `asc pin set <harness> [id]` | Selects a retained Pin or retains and selects an eligible local report by ID or unique prefix. Omit the ID for the latest eligible local report by start time. |
| `asc pin list <harness>`     | Lists evaluation times and full report IDs in chronological order. Marks the current Pin.                                                                      |
| `asc sync`                   | Writes the generated types of the Fake Servers and the Git setup of `.ascendo/`.                                                                               |
| `asc clean`                  | Shows what each cleanup would free and what the User would lose. It deletes nothing.                                                                           |
| `asc clean logs`             | Deletes the reports, their HTML pages, the raw logs, and the leftovers of interrupted writes.                                                                  |
| `asc clean unused`           | Deletes the Sessions that the current Suite cannot reach.                                                                                                      |
| `asc clean superseded`       | Deletes every Session that the next Invocation would not reuse.                                                                                                |
| `asc clean transcripts`      | Deletes the Evidence and the Resume Data of every Session. The results stay.                                                                                   |

Each Runner command passes the current directory to the Runner as the project root. Put options after the complete command path. For example, `asc run lite --suite checks --marketplace plugins --refresh plugin tracker` selects the Group `tracker`. Ctrl+C aborts the Invocation. A second Ctrl+C ends the process as usual.

`--suite <dir>` names the Suite and defaults to `./evals`. `--marketplace <dir>` names the Plugin Source and defaults to the current directory. Both apply to `run`, `list`, `clean`, `clean unused`, and `clean superseded`. Only `--suite` applies to `sync`. Neither applies to `pin` or `mcp`. A command rejects an explicit option that does not apply to it.

`--refresh <scope>` replaces the stored Generations of the selected Chains. The scopes `baseline` and `plugin` replace Chains in the named Condition. The scope `all` replaces Chains in both Conditions. A replaced Chain starts at Generation 1. Without `--refresh` the Invocation reuses valid Generations.

`asc sync --share <level>` chooses which files of the cache to commit:

- `pins` takes only the Pins.
- `results` adds what decides a Verdict without any quoted text.
- `transcripts` adds the Evidence. It is the default.

The choice belongs in the `prepare` script of the project. Every sync writes it again. The command prints what is ready to commit.

The subcommands of `asc clean` go from what costs nothing to get back to what costs the most. The help of each one names the loss. A team that shares the cache loses the same Sessions with the next commit. No subcommand asks a question. The bare command therefore deletes nothing.

The checkout lock is shared by `asc run` through its HTML pages and by `asc pin list` through its listing. Both wait for exclusive holders. Changes of selection, `asc list`, and `asc clean` require exclusive access and fail immediately if busy. `asc sync` takes no lock.

## Output

`asc mcp` loads `@ascendo/mcp` only when the server starts. If the package or a dependency is missing during import, the command prints installation instructions to standard error and exits with code 1. Other import errors retain their original diagnostics. Standard output is reserved for protocol messages.

The CLI discovers the optional `@ascendo/reporter-html` package at server startup. It supplies standalone rendering and section rendering when available. Only a read of the App, a section, or a standalone HTML Resource loads the renderer.

`asc list` prints each matching Case ID once on standard output in Suite order. Each line ends with a newline. An empty list prints nothing and exits with 0.

When a Second Wave increases the planned total, `asc run full` announces the new total and the additional Runs on standard error before the next progress line. The notice uses yellow when standard error supports color. The total spans all Roles and Harnesses.

`asc run` prints one progress line for each finished Run and the terminal report of each Harness through the ANSI reporter. Its last line of each Harness gives the first 8 characters of the report ID. `asc pin set` takes that prefix. The terminal report uses the sections "Grader Requirements Failed", "Unresolved Evidence", and "Grader Comparisons" for enforcement findings. It prints "Disclosed Runs" after "Pessimized Runs". Each disclosed Run names the declared scripts of each Plugin with each call and each line of output that named them. Its warning says that the reuse trusts `dangerouslyDeclaredReads` to list every file that the scripts can read.

The HTML reporter is an optional peer. When the project installs it, `asc run` also writes a page of each report below `.ascendo/+local/+html/+harnesses/<harness>/` with the name of the JSON report and the extension `.html`. If the package or a dependency is missing during import, the command prints installation instructions to standard error and skips the pages. The renderer must load before any Session starts when the package import succeeds. Other import errors fail the Invocation. The Runner owns the output directory and deletes the pages during `asc clean`. A page marks an Attempt with a Disclosure by a disclosure icon next to the pessimization icon. Its legend explains both icons.

Each cleanup prints what it deleted, the freed size in decimal units, and the number of deleted Sessions.

`asc pin` warns when the Pin of a Harness mixes Sessions or Votes of several Harness versions.

An error that ends a command prints as the formatted chain of its causes. The command then exits with 1.

## Exit Codes

The first matching row across all Harnesses decides the exit code. The report keeps every finding.

| Code  | Meaning                                                                                |
| ----- | -------------------------------------------------------------------------------------- |
| `130` | Ctrl+C interrupted the Invocation.                                                     |
| `1`   | A command failed or a stop ended a Harness.                                            |
| `3`   | A Grader requirement failed, including an absolute Plugin failure limit.               |
| `2`   | A Role of the Plugin Condition is `REGRESSED` against the Pin.                         |
| `4`   | Required Grader evidence is unresolved or a selected Case has no completed Plugin Run. |
| `5`   | A Pin conflict remains.                                                                |
| `0`   | None of the above.                                                                     |

The checks apply to both Modes and to subsets. A failed Baseline check alone never blocks an Invocation.
