# Pin

A Pin is a deliberate reference: the score tallies of a complete `full` report of the whole Suite that the author chose. Each later Invocation of either Mode compares both Conditions with it. The check of a Pin reads the Pin, the current Suite, and the current Plugins. It never reads the Store. A checkout without the Store therefore reaches the same answer.

## Selection

Each Harness has a directory at `.ascendo/+pins/<harness>/`. Each immutable Pin takes the filename `<startedAt>-<report-id>.json`. The UTC timestamp uses the precision of the Invocation clock and omits colons. The full report ID distinguishes Invocations with equal timestamps. The file `+current` contains the exact filename and a newline. Its absence leaves the Harness without a comparison. A malformed selection, missing target, or mismatch of Harness ID, timestamp, or report ID stops the Invocation. Neither Mode scans history.

- `asc pin set <harness> <id>` resolves the ID or a unique hexadecimal prefix across retained Pins and local reports of that Harness. It restores a retained Pin when both sources have that ID. Restoring a retained Pin works after `asc clean`. If the ID names only a local report, it retains and selects an eligible report. An eligible report is a valid and complete `full` report of the whole Suite. Rejection can list up to five recent eligible reports.
- `asc pin set <harness>` uses the eligible local report with the latest `startedAt`. Use an explicit ID when several eligible reports share that time. A conflict with the selected report ends the command.
- `asc pin list <harness>` lists retained Pins by evaluation time and marks the current one.

A writer holds the exclusive checkout lock. It stages writes in `.ascendo/+local/+pin-staging/`. It publishes the complete snapshot through a hard link before atomically replacing `+current`. The staging directory and the Pin directory must share a filesystem that supports hard links. Retaining the same content again leaves the snapshot intact. Git can merge changes to separate Harnesses independently. Competing selections for one Harness require a choice.

## Contents

The Pin holds the ID and `startedAt` of its report, the inputs that may change, and the definition of each Case. For each Condition of a Case, it holds the tally and the Observation. The inputs of a Case fall into two groups:

| Input               | Against the Pin                                                                                                   | Contents                                                                                                                                                                                                                       |
| ------------------- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Case definition** | Must match. Otherwise, the Case is left out as `changed`. A Case that the Pin does not hold is also listed there. | The prompt and its overrides, the start (`+world.ts` and `+workspace/` or the Conversation and the Turns that the Case continues), the Plugin Set, the Server Set and each Fake Server in it, and the Graders described below. |
| **May change**      | May differ. The report names each one that differs.                                                               | The contents of each Plugin, the Harness versions that ran the completed Sessions of each Condition and cast their Votes, and the settings of the Harness.                                                                     |

The Pin stores a digest for each Case definition. If a Pin uses a different definition of the inputs, the digest cannot establish equivalence. The report lists that Case under `changed`. The Pin and its selection stay intact.

The Case definition uses the Judge digests that name the stored Votes. When no Code Grader has `cache: false` it also uses the Code Grader digests that name the stored scores. It covers the ID, effective weight, and effective `zeroOnFailure` of each Grader. Enforcement settings play no part in scoring or Case matching. A change to a requirement can therefore reuse cached evidence. Regrading the cached evidence or collecting a fresh, independent validation may be needed to calibrate a threshold.

- Each Judge contributes the inputs to its Votes. These include the rubric, the system prompt, the rendering and normalization versions, the Judge Harness ID, the Runtime, the effective Vote settings, and the effective Vote count. Moving a default or changing only enforcement in front matter preserves the comparison unless the file itself is also an input to code.
- Each Code Grader contributes its source, its imports and their resolutions, and the shared files of `+graders/`. Its declaration identifies the Evidence and any selected databases. Only a check that declares the trace depends on the normalization version. A Code Grader with `cache: false` can read every file in `+graders/`. Its Case therefore covers that whole directory including the original Judge files. A continued Turn with any Code Grader also covers its whole `+graders/` directory. An edit to executable source always counts even if it only changes a setting.

The Harness versions of a Condition differ when the Invocation has one that the Pin lacks for that Condition. The versions of the Sessions and those of the Votes are compared on their own. A Pin without Votes has none to compare. Fewer versions are no difference: `lite` reads only the First Wave of the pinned Runs.

A change to the effective Vote settings leaves the affected Cases out as `changed`. The built-in Harnesses keep separate model defaults for Runs and Votes. An agent Runtime or Suite setting change remains comparable. The Pin reports the difference. Built-in tool selection applies only to the agent. A selection in a Case or a Turn is an override. Editing it changes the definition of that Case or of each Case that continues the Turn.

## Comparisons

Pin format `5` keeps a tally for each Grader in each Condition. The fields `runs`, `passes`, and `total` count Completed Runs, their passes, and their score total. The optional `unavailable` counts Completed Runs where the Grader could give no result. Each such Run contributes zero to the total. The optional `errored` records the number of errored Runs in `runs` and the number that established a Grader failure in `failures`. A tally can consist entirely of errored Runs.

A matching Case definition and Grader ID allow the report to compare Plugin Effects. Descriptive comparisons use Completed Runs. Enforcement uses all planned Runs. Each Unavailable result and each errored Run without a confirmed failure widens the range of possible pass rates. The lower bound counts only confirmed passes. The upper bound also counts those unknown outcomes as passes. A Change subtracts the upper reference bound from the lower current bound and the lower reference bound from the upper current bound. This applies both to the Plugin Condition and to the Plugin Effect. A missing Pin, an unmatched Case, or a missing required tally leaves the requirement Unresolved. Enforcement affects no Verdict.

The Plugin tally can also hold the counts of passed and finished Runs and the breakdown by Trigger. These support Case diagnostics. A tally without them still contributes to the Verdict.

A Pin also holds the Trigger counts of each Turn and the definition of the Turn. The definition covers the prompt and its overrides, the Plugin Set, the Server Set, the assertions, and the Turn before it or the start of the Conversation. It leaves out `triggers`. The report shows the pinned counts only when the definitions match. They affect no Verdict and no exit code. A Case that continues a Turn starts from that definition.

For each Role, the comparison uses the same differences, union interval, clip, and `detectable` as the Verdicts. The pinned tally takes the place of the Baseline Condition. The comparisons are:

- **The Plugin Condition against the pinned Plugin Condition.** This comparison detects regressions.
- **The Baseline Condition against the pinned Baseline Condition.** This shows what an upgrade did without the Plugin once the Baseline Runs ran again on the new version. It does not affect the exit code.

Both comparisons use the `non-regression` test with $\delta = 0.1$ for both Roles:

| Verdict        | Rule           |
| -------------- | -------------- |
| `REGRESSED`    | $U < -\delta$  |
| `IMPROVED`     | $L > 0$        |
| `SUSTAINED`    | $L > -\delta$  |
| `INCONCLUSIVE` | any other case |

The `non-regression` test is a non-inferiority test that also reports superiority when the interval lies above 0. Both read the same interval. This is a closed test procedure. Neither therefore needs a correction for multiplicity. A Plugin change should make no Role worse. The Role therefore does not change the rule.

In either Mode, a Plugin Condition that is `REGRESSED` against the Pin in any Role gives exit code 2 unless a stop or a failed Grader requirement takes precedence. Pinning a report never waives a failed Grader requirement. The nominal one-sided error at the margin is 2.5% per Role. Actual error rates can differ when Runs share evidence.

`lite` compares the First Wave of each Condition with the pinned Runs. The Second Wave of `full` sizes the comparison against the Baseline Condition. Each Pin comparison gives its own estimate of `detectable`. The interval alone decides whether the Role sustained its score within the margin.

## Conflicts

A Pin cannot compare a Case whose definition changed. When the pinned Runs of the Case observed a part of a Plugin that changed too, nothing measures what the Plugin change did to the Case. Ascendo treats such a Case as a conflict.

For the Plugin Condition of each Case, the Pin holds the union of the Observations of its pinned Runs and of the Recordings that they continue. The Baseline Condition loads no Plugin. Its Observation in the Pin is empty. For each Plugin of the Plugin Set, it holds the surface digest and the scope digest of the Plugin in its Plugin Set and the digest of each observed Excerpt in `excerpts` by its ID, `<plugin>:<part>:<path>`. A Plugin that a Run observed Whole counts as the ID `<plugin>:*` with its full digest. A pinned Case conflicts when its definition changed and any of these digests differs from the current Plugins. `asc pin set` takes the current digests from the `inputs` of the new report.

A conflict has these effects:

- `asc run` prints it before any Session. A Pin conflict alone gives exit code 5. Stops, failed Grader requirements, regressions, and Unresolved Evidence take precedence.
- `asc pin set` fails on promotion and writes no Pin.
- The message gives the order that keeps every comparison: restore the pinned Plugin, run and pin the changed Cases, and then reapply the Plugin change.
- To accept a new reference without a comparison, the author removes only `+current` before pinning the accepted report. The previous snapshots remain available.

These are no conflict: a change of a Case alone, an edit of on-demand Excerpts that no pinned Run observed, a new Case, a removed Case, and a Plugin that the Pin does not hold.

A Suite can import a file that also belongs to a Plugin. Every edit of that file changes both. The message then names the file. The `inputs` of a report therefore hold the shared files of each Case.

## Sources

- [Points to Consider on Switching between Superiority and Non-Inferiority](https://www.ema.europa.eu/en/documents/scientific-guideline/points-consider-switching-between-superiority-and-non-inferiority_en.pdf) (EMA, CPMP/EWP/482/99): superiority read from a non-inferiority interval needs no correction for multiplicity.
