# The `asc` Command

This package is the command line of Ascendo. It resolves paths relative to the current directory, parses arguments, and renders the reports of core. It holds no rule of its own about Cases, Runs, or Verdicts.

## Commands

| Command                   | Effect                                                                                                        |
| ------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `asc run lite [globs...]` | Runs the First Wave of the selected Cases.                                                                    |
| `asc run full [globs...]` | Runs both Waves of the selected Cases.                                                                        |
| `asc pin [id]`            | Pins the newest complete `full` report of the whole Suite, or the report whose ID starts with `id`.           |
| `asc sync`                | Writes the generated types of the Fake Servers and `.ascendo/.gitignore`.                                     |
| `asc clean`               | Deletes the reports, their HTML pages, and the raw logs below `.ascendo/local/`. The Store and the Pins stay. |

Every command passes the current directory to core as the project root. `--suite <dir>` names the Suite and defaults to `./evals`. `asc run` also passes `--marketplace <dir>` as the Plugin Source. It defaults to the current directory. `--force` deletes the stored Generations of every selected Chain and runs it again from Generation 1. Ctrl+C aborts the Invocation. A second Ctrl+C ends the process as usual.

## Output

`asc run` prints one progress line for each finished Run and the terminal report of each Harness through the ANSI reporter. Its last line of each Harness gives the first 8 characters of the report ID. `asc pin` takes that prefix.

The HTML reporter is an optional peer. When the project installs it, `asc run` also writes a page of each report below `.ascendo/local/html/harnesses/<harness>/` with the name of the JSON report and the extension `.html`. Without it, `asc run` writes no page. A missing module skips the pages. Any other failure to load the reporter fails the Invocation before the Suite runs. The CLI owns the HTML pages. `asc clean` therefore deletes them too.

`asc pin` warns when the Pin of a Harness mixes Sessions or Votes of several Harness versions.

An error that ends a command prints as the formatted chain of its causes. The command then exits with 1.

## Exit Codes

| Code  | Meaning                                                                                                                      |
| ----- | ---------------------------------------------------------------------------------------------------------------------------- |
| `130` | Ctrl+C interrupted the Invocation. It wins over every other code.                                                            |
| `1`   | A stop ended a Harness, a command failed, or a complete Invocation conflicts with the Pin without a regression.              |
| `2`   | A complete Invocation has a Role of the Plugin Condition of any Harness that is `REGRESSED` against the Pin of that Harness. |
| `0`   | Anything else. A Run that fails its Graders is a result, not a failure.                                                      |

A stop keeps its own exit code. A regression therefore decides only a complete Invocation.
