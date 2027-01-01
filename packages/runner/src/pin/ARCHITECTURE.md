# Pins

A checkout with just the selected Pin must reach the same comparison as one with the entire Store. A Pin therefore keeps the measurements, inputs, and Observations needed to interpret them. It needs no quoted Evidence or earlier reports.

## Selection

Each Harness retains immutable `.ascendo/+pins/<harness>/<startedAt>-<report-id>.json` snapshots. The UTC time omits colons. `+current` contains one exact filename and a newline. Absence means no comparison. An invalid selection stops the Invocation before paid work. Scanning for another plausible Pin would silently change the reference.

A full ID or unique hexadecimal prefix selects a retained Pin or promotes a local report. Prefer the retained snapshot if both match. Omission chooses the latest eligible local start time. Ties require an explicit choice. Eligibility requires the whole Suite in `full` with no stop, Errored Run, or interrupted Run. An Unavailable prerequisite can leave a dependent Case unscored even when the Invocation finished. Failed and Blocked Runs must remain eligible. Excluding them would favor lucky samples. A Pin does not waive a failed requirement.

A writer holds the exclusive checkout lock. It stages writes in `.ascendo/+local/+pin-staging/`. It publishes the complete snapshot through a hard link before atomically replacing `+current`. The staging directory and the Pin directory must share a filesystem that supports hard links. Retaining the same content again leaves the snapshot intact. Git can merge changes to separate Harnesses independently. Competing selections for one Harness require a choice.

## Contents

The Pin holds the ID and `startedAt` of its report, the inputs that may change, and the definition of each Case. For each Condition of a Case, it holds the tally and the Observation. Two kinds of input determine comparability.

| Input               | Against the Pin                                                                                                   | Contents                                                                                                                                                                                                                                                 |
| ------------------- | ----------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Case definition** | Must match. Otherwise, the Case is left out as `changed`. A Case that the Pin does not hold is also listed there. | The prompt and its overrides, the start (`+world.ts` and `+workspace/` of the Root Case with each earlier message, its overrides, and its Blocking Graders), the Plugin Set, the Server Set and each Fake Server in it, and the Graders described below. |
| **May change**      | May differ. The report names each one that differs.                                                               | The contents of each Plugin, the Harness versions that ran the Counted Runs of each Condition and cast their Votes, and the settings of the Harness.                                                                                                     |

The Pin stores a digest for each Case definition. If a Pin uses a different definition of the inputs, the digest cannot establish equivalence. The report lists that Case under `changed`. The Pin and its selection stay intact.

The Case definition uses the same score and Vote dependencies as reuse plus effective weights, `zeroOnFailure`, and earlier Blocking Graders. A Code Grader with `cache: false` can read any file of `+graders/`. Its definition therefore covers that whole directory including Judge files. Enforcement changes alone preserve comparability. An edit to executable source still counts.

A Suite-level agent setting or version change can be measured. A Case override changes the question. Effective Vote settings change the measuring instrument. Both invalidate the affected Case definition. Compare agent and Vote versions separately per Condition. New versions matter. Seeing fewer versions can simply mean an earlier Verdict.

## What Can Be Compared

Each Grader tally records `runs`, `passes`, `total`, and optionally `unavailable` per Condition. Plugin tallies can also preserve pass and Trigger details. An unmatched definition or missing tally cannot establish compliance. When all current Runs belong to the Pin, use the pinned sample for the unchanged Condition in enforcement. Otherwise a subset could fail against itself.

A statistical comparison excludes Runs ending with a pinned Session. They would confirm themselves. A continuation after a pinned reply can still give a new Run. A Role without a pinned measurement in a Condition has no comparison there. A Pin saves the sum of lower scores in `total` and the sum of upper scores in `totalUpper` when they differ. Divide both by the same Run count. Use the higher pinned mean to test a gain or non-regression. Use the lower one to test a regression. A current Run with an Unavailable prerequisite contributes the full unit interval to the comparison. It supplies no fresh Session. Using just the finished Runs could select the Attempts whose prerequisites were easiest to establish. The Baseline comparison diagnoses changes outside the Plugin. Only a Plugin regression can fail the command on this ground.

The pinned mean has sampling error. This matters most with few pinned Attempts and many new ones. With 1 pinned and 5 new Attempts per Case in simulations of 10 to 40 Cases, an unchanged Plugin regressed in at most 2.4% of reports. With 20 new Attempts it improved in up to 11%. A test accounting for noise on both sides missed most losses of 20 to 30 percentage points. The fixed-reference test accepts this limitation.

## Conflicts

Changing a Case excludes it from comparison. If the Plugin behavior it once exercised also changed, the Suite can no longer measure that edit. A conflict requires both changes. New or removed Cases and edits to unobserved on-demand files alone do not qualify.

The Pin unions Observations across the entire pinned Run. Compare Surface, scope, and observed dependency digests for each Plugin. A Whole Observation uses the full digest. The Baseline has no Plugin observations. Promotion uses the candidate report's inputs. A file imported by the Suite can also belong to a Plugin. Naming shared files makes simultaneous changes explainable.

A conflict is reported before execution and prevents promotion. To preserve the comparison, restore the pinned Plugin, evaluate and pin the changed Cases, then reapply the Plugin edit. To accept a new reference explicitly, remove only `+current` before promotion. Earlier snapshots survive.
