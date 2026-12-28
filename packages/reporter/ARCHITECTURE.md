# Reporter Contract

The Runner assembles one report per Harness. A report records the settings and Versions of an Invocation, the Runs and their summaries, the Verdicts, the limit of its Mode, and the inputs and Observations for a Pin. It records the result of comparing with a selected Pin when one exists. The settings identify the Harness ID, Runtime, and resolved Suite defaults of each role. The format version identifies the structure of the saved report.

Each change to a Harness setting in a Pin comparison omits `from` or `to` when the setting is absent on that side. An explicit `null` is a setting value.

The reporter contract validates decoded report data. Reporters and frontends consume the validated fields to render the report. They can interpret the same data in a terminal, browser, or server process. Reading and writing report files belong to the Runner.

## Command Outcome

The command outcome reads the report of every Harness. It checks for an interrupt, another stop, an Errored Run, a failed Grader requirement, a Plugin regression against a Pin, Unresolved Evidence, and a Pin conflict in that order. A stopped Harness reports no regression. A report with an Errored Run has no Verdict and therefore no regression. A regression names the Pin and the Roles that regressed. The outcome retains the findings of each Harness even when another finding determines the outcome.

A report with a Pin conflict holds `pinConflict`. It identifies the Harness, the ID of the pinned report, the Pin file relative to the project root, the affected Cases and Plugins, and the files that they share. The saved report therefore carries the same evidence for the command outcome as the live Invocation.

## Conversations

`messages` of a finished Run lists its Sessions from the Root Case on. The last one ended the Run. It answers the message of the Case itself unless the Run ended early. The Runs of one Attempt repeat the Sessions that they share. A reader takes the Triggers of a Case only from the answer to its own message. Costs and warnings cover all of them.

`checks` of a message holds the grade of each Blocking Grader on the reply. The list is empty for the message of the Case itself. Its Graders are in `graders` of the Run.

A Run is `completed`, `blocked`, or `errored`. A Blocked Run of a Target counts with a score of 0. No summary counts one of a Canary. Each Grader of its Case appears as an Unavailable check whose rationale names the Case that ended the Conversation.

## Grades

Each Code Grader reports the original `value` beside `score`. A Boolean records a decision. A number records a measurement. A null records Unavailable. The score must agree with that value. A Grader summary covers at least one Counted Run. It counts Unavailable results separately. An Unresolved requirement retains its possible range when the tallies exist.

A Role whose Runs a stop cut off has an `INCONCLUSIVE` Verdict with 0 Attempts. A report with an Errored Run keeps its aggregates and has no Verdict. This package holds the sentence that explains it. It also tells how far each Role got. Every reporter thus gives the same advice.

## Score Drops

A Score Drop is a Case whose mean Plugin score lies below its Baseline mean or its pinned mean. A Case without a new Run since the Pin has no drop against it. It lists the scores of each Attempt that both Conditions ran and how often each Condition reached the Case. It is a Repeated Drop when at least three Attempts lost 0.5 or more and the Baseline mean is at least 0.9. A Role can improve while one of its Cases breaks. A break in a few Cases rarely changes a Verdict. Score Drops show both. They change no Verdict and no exit code.
