# Reporter Contract

The Runner assembles one report per Harness. A report records the settings and Versions of an Invocation, the Runs and their summaries, the Verdicts and Wave sizing, and the inputs and Observations for a Pin. It records the result of comparing with a selected Pin when one exists. The settings identify the Harness ID, Runtime, and resolved Suite defaults of each role. The format version identifies the structure of the saved report.

Each change to a Harness setting in a Pin comparison omits `from` or `to` when the setting is absent on that side. An explicit `null` is a setting value.

The reporter contract validates decoded report data. Reporters and frontends consume the validated fields to render the report. They can interpret the same data in a terminal, browser, or server process. Reading and writing report files belong to the Runner.

## Command Outcome

The command outcome reads the reports of the selected Harnesses. It checks for an interrupt, another stop, a failed Grader requirement, a Plugin regression against a Pin, Unresolved Evidence, and a Pin conflict in that order. A stopped Harness reports no regression. A regression names the Pin and the Roles that regressed. The outcome retains the findings of each Harness even when another finding determines the outcome.

A report with a Pin conflict holds `pinConflict`. It identifies the Harness, the ID of the pinned report, the Pin file relative to the project root, the affected Cases and Plugins, and the files that they share. The saved report therefore carries the same evidence for the command outcome as the live Invocation.

## Conversations

`messages` of a finished Run lists its Sessions from the root Case on. The last one ended the Run. It answers the message of the Case itself unless the Run ended early. A reader takes the Triggers of a Case only from the answer to its own message. Costs and warnings cover all of them.

`checks` of a message holds the grade of each Blocking Grader on the reply. The list is empty for the message of the Case itself. Its Graders are in `graders` of the Run.

A Run is `completed`, `blocked`, or `errored`. A Blocked Run has a score of 0. Each Grader of its Case appears as an Unavailable check whose rationale names the Case that ended the Conversation.

## Grades

Each Code Grader reports the original `value` beside `score`. A Boolean records a decision. A number records a measurement. A null records Unavailable. The score must agree with that value. A Grader summary covers at least one Counted Run. It counts Unavailable results separately. An Unresolved requirement retains its possible range when the tallies exist.

A report has no aggregate and no Verdict when a stop ended the Harness before its first Run.
