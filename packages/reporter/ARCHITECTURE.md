# Reporter Contract

The Runner assembles one report per Harness. A report records the settings and Versions of an Invocation, the Runs and their summaries, the Verdicts and Wave sizing, and the inputs and Observations for a Pin. It records the result of comparing with a selected Pin when one exists. The settings identify the Harness ID, Runtime, and resolved Suite defaults of each role. The format version identifies the structure of the saved report.

Each change to a Harness setting in a Pin comparison omits `from` or `to` when the setting is absent on that side. An explicit `null` is a setting value.

The reporter contract validates decoded report data. Reporters and frontends consume the validated fields to render the report. They can interpret the same data in a terminal, browser, or server process. Reading and writing report files belong to the Runner.

## Command Outcome

The command outcome reads the reports of the selected Harnesses. It checks for an interrupt, another stop, a failed Grader requirement or Turn Assertion, a Plugin regression against a Pin, Unresolved Evidence, and a Pin conflict in that order. A stopped Harness reports no regression. It retains the findings of each Harness even when another finding determines the outcome.

A report with a Pin conflict holds `pinConflict`. It identifies the Harness, the ID of the pinned report, the Pin file relative to the project root, the affected Cases and Plugins, and the files that they share. The saved report therefore carries the same evidence for the command outcome as the live Invocation.

## Recordings and Turns

A Recording is to a Turn what a Run is to a Case. `recordings` lists the Sessions. `turns` summarizes them. Triggers have the same shape in a Case and in a Turn. A Turn has no score. Its Trigger counts therefore omit the means.

Each Code Grader reports the original `value` beside `score`. A Boolean records a decision. A number records a measurement. A null records Unavailable. The score must agree with that value. A Grader summary counts Unavailable results separately. An Unresolved requirement retains its possible range when the tallies exist.

`checks` of a Recording holds the Turn Assertions. It is empty when the Turn has none or when a stop ended their check. Each check reports `PASS`, `FAIL`, `UNAVAILABLE`, or `ERROR` with the available rationale or Votes. `blocked` lists the Case IDs that cannot resume that Recording. A blocked Case fails the command and prevents pinning. The report lists affected Roles in `incompleteRoles`. It lists every Role there when a stop ended the Harness before its first Run. These Roles have no aggregate or Verdict. Their completed Case results remain available.
