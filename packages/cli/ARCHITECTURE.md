# The `asc` Command

This package is the command line of Ascendo. It resolves paths relative to the current directory, parses arguments, and renders the reports of core. It holds no rule of its own about Cases, Runs, or Verdicts.

Node.js 26.5.0 is the first release with both text imports and the Map methods used to record Suite dependencies. The supported range is `^26.5.0`. The launcher enables Node's `--experimental-import-text` flag for Suite discovery. A process that calls core directly must enable the same flag to import SQL and Markdown.

## Commands

| Command                         | Effect                                                                                                                                                                        |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `asc run lite [globs...]`       | Runs the First Wave of the selected Cases.                                                                                                                                    |
| `asc run full [globs...]`       | Runs both Waves of the selected Cases.                                                                                                                                        |
| `asc pin <harness> <id>`        | Retains and selects one eligible report by ID or unique prefix. Use `asc pin add <harness> <id>` for a Harness named `list`, `add`, `select`, or `help`.                      |
| `asc pin list <harness>`        | Lists evaluation times and full report IDs in chronological order. Marks the current Pin.                                                                                     |
| `asc pin select <harness> <id>` | Selects a retained Pin by ID or unique prefix.                                                                                                                                |
| `asc sync`                      | Writes the generated types of the Fake Servers and `.ascendo/.gitignore`.                                                                                                     |
| `asc clean`                     | Deletes the reports, their HTML pages, the raw logs, the leftovers of interrupted writes, and the evidence of the Store that the current Suite no longer uses. The Pins stay. |

Every command passes the current directory to core as the project root. `--suite <dir>` names the Suite and defaults to `./evals`. `asc run` and `asc clean` also pass `--marketplace <dir>` as the Plugin Source. It defaults to the current directory. Ctrl+C aborts the Invocation. A second Ctrl+C ends the process as usual.

`--refresh <scope>` replaces the stored Generations of the selected Chains. The scopes `baseline` and `plugin` replace Chains in the named Condition. The scope `all` replaces Chains in both Conditions. A replaced Chain starts at Generation 1. Without `--refresh` the Invocation reuses valid Generations.

`asc clean --aggressive` keeps only the Generations that the next Invocation reuses and the plans of a `full` Invocation of the whole Suite.

The checkout lock is shared by `asc run` through its HTML pages and by `asc pin list` through its listing. Both wait for exclusive writers. Changes of selection and `asc clean` require exclusive access and fail immediately if busy. `asc sync` takes no lock.

## Output

When a Second Wave increases the planned total, `asc run full` announces the new total and the additional Runs on standard error before the next progress line. The notice uses yellow when standard error supports color. The total spans all Roles and Harnesses.

`asc run` prints one progress line for each finished Run and the terminal report of each Harness through the ANSI reporter. Its last line of each Harness gives the first 8 characters of the report ID. `asc pin` takes that prefix. The terminal report prints the section "Disclosed Runs" after "Pessimized Runs". Each disclosed Run names the declared scripts of each Plugin with each call and each line of output that named them. Its warning says that the reuse trusts `dangerouslyDeclaredReads` to list every file that the scripts can read.

The HTML reporter is an optional peer. When the project installs it, `asc run` also writes a page of each report below `.ascendo/local/html/harnesses/<harness>/` with the name of the JSON report and the extension `.html`. Without it, `asc run` writes no page. A missing module skips the pages. Any other failure to load the reporter fails the Invocation before the Suite runs. The CLI owns the HTML pages. `asc clean` therefore deletes them too. A page marks an Attempt with a Disclosure by a disclosure icon next to the pessimization icon. Its legend explains both icons.

`asc clean` prints the number of deleted Sessions with their size in decimal units and each deleted directory below `.ascendo/local/`.

`asc pin` warns when the Pin of a Harness mixes Sessions or Votes of several Harness versions.

An error that ends a command prints as the formatted chain of its causes. The command then exits with 1.

## Exit Codes

The first matching row across all Harnesses decides the exit code. The report keeps every finding.

| Code  | Meaning                                                                                |
| ----- | -------------------------------------------------------------------------------------- |
| `130` | Ctrl+C interrupted the Invocation.                                                     |
| `1`   | A command failed or a stop ended a Harness.                                            |
| `3`   | A Plugin check propagated a failure to a Case.                                         |
| `2`   | A Role of the Plugin Condition is `REGRESSED` against the Pin.                         |
| `4`   | A propagating check remains unresolved or a selected Case has no completed Plugin Run. |
| `5`   | A Pin conflict remains.                                                                |
| `0`   | None of the above.                                                                     |

The checks apply to both Modes and to subsets. A failed Baseline check alone never blocks an Invocation.
