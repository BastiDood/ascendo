# Pin

A Pin is a deliberate reference: the score tallies of a complete `full` report of the whole Suite that the author chose. Each later Invocation of either Mode compares both Conditions with it. The check of a Pin reads only the Pin and the current Plugins, never the Store. `.ascendo/store/` is never committed. CI and every checkout therefore reach the same answer.

## Selection

`asc pin` selects a report by these rules:

- `asc pin` pins the newest complete `full` report of the whole Suite.
- `asc pin <id>` pins the report whose ID starts with `<id>`. Git takes a commit the same way. `asc run` prints the first 8 characters of the ID in its last line.
- A prefix that more than one report shares is rejected with the full IDs of the matches.
- A `lite` report, a stopped report, and a report of a subset cannot become the Pin. A `lite` report stops before its Verdicts reach the target. A Pin of a subset would drop the tallies of every other Case.
- An unknown or unpinnable ID is rejected with the five newest complete `full` reports of the whole Suite. The message gives the ID, `startedAt`, and the Plugin Verdicts of each. The author picks one from the message.

`asc pin` skips `lite` reports by their file name. It reads the `full` reports one at a time, newest first, and stops at the first one that it needs.

Each Harness has its own Pin at `.ascendo/pins/<harness>.json`. `asc pin` reads the reports of each Harness and pins each Harness that has a report to pin:

- A Harness without one keeps its Pin.
- When no Harness has one, the error gives the rejection of each Harness.
- When one Harness has a conflict (see [Conflicts](#conflicts)), no Harness gets a Pin.

Only `asc pin` writes the Pins. A regressed Run therefore never becomes the reference unless the author pins it.

## Contents

The Pin holds the ID and `startedAt` of its report, the inputs that may change, and the definition, the tally, and the Observation of each Condition of each Case. The inputs of a Case fall into two groups:

| Input               | Against the Pin                                          | Contents                                                                                                                                                                                                                                                                                     |
| ------------------- | -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Case definition** | Must match. Otherwise the Case is left out as `changed`. | The prompt and its overrides, the start (`+world.ts` and `+workspace/`, or the Conversation and the Turns that the Case continues), the Plugin Set, the Server Set and each Fake Server in it, `+graders/`, and of each Judge the judge Harness, its settings, its overrides, and its Votes. |
| **May change**      | May differ. The report names each one that differs.      | The contents of each Plugin, the Harness versions that ran the completed Sessions of each Condition and cast their Votes, and the settings of the Harness.                                                                                                                                   |

The Case definition also covers the effective `zeroOnFailure` and `propagateOnFailure` settings of each Grader. Changing a Suite or Case default that every affected Grader overrides leaves the definition unchanged. Editing a Grader file still changes the definition through `+graders/`.

The Harness versions of a Condition differ when the Invocation has one that the Pin lacks for that Condition. The versions of the Sessions and those of the Votes are compared on their own. A Pin without Votes has none to compare. Fewer versions are no difference: `lite` reads only the First Wave of the pinned Runs.

A Harness that judges its own Runs shares its model settings with its Votes. A change to those settings leaves Cases with Judges out as `changed`. Built-in tool selection in the Harness settings applies only to the agent. The Pin reports a settings difference. A selection in a Case or a Turn is an override. Editing it changes the definition of that Case or of each Case that continues the Turn.

## Comparisons

The Plugin tally can also hold the counts of passed and finished Runs and the breakdown by Trigger. These support Case diagnostics. A tally without them still contributes to the Verdict.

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

In either Mode a Plugin Condition that is `REGRESSED` against the Pin in any Role gives exit code 2 unless a stop or a propagated failure takes precedence. Pinning a report never waives a propagated failure. The nominal one-sided error at the margin is 2.5% per Role. Actual error rates can differ when Runs share evidence.

`lite` compares the First Wave of each Condition with the pinned Runs. The Second Wave of `full` sizes the comparison against the Baseline Condition. Each Pin comparison gives its own estimate of `detectable`. The interval alone decides whether the Role sustained its score within the margin.

The Store keeps `lite` cheap during iteration. A Baseline Session loads no Plugin. A Plugin edit therefore never invalidates it. The first `lite` of a Suite pays for the Baseline Condition once. When the Plugin is unchanged, `lite` reuses the First Wave of both Conditions from the Store and costs nothing.

## Conflicts

A Pin cannot compare a Case whose definition changed. When the pinned Runs of the Case observed a part of a Plugin that changed too, nothing measures what the Plugin change did to the Case. Ascendo treats such a Case as a conflict.

For each Condition of each Case, the Pin holds the union of the Observations of its pinned Runs and of the Recordings that they continue. For each Plugin of the Plugin Set of the Condition, it holds the surface digest and the scope digest of the Plugin in its Plugin Set and the digest of each observed Excerpt in `excerpts` by its ID, `<plugin>:<part>:<path>`. A Plugin that a Run observed Whole counts as the ID `<plugin>:*` with its full digest. A pinned Case conflicts when its definition changed and any of these digests differs from the current Plugins. `asc pin` takes the current digests from the `inputs` of the new report.

A conflict has these effects:

- `asc run` prints it before any Session. A Pin conflict alone gives exit code 5. Stops, propagated failures, regressions, and unresolved evidence take precedence.
- `asc pin` fails and writes no Pin.
- The message gives the order that keeps every comparison: restore the pinned Plugin, run and pin the changed Cases, and then reapply the Plugin change.
- To accept a new reference without a comparison, the author deletes the Pin of the Harness and runs `asc pin`. A Pin that Ascendo cannot read has to be restored or deleted too. `asc pin` does not replace it either.

These are no conflict: a change of a Case alone, an edit of a Plugin that its pinned Runs did not observe, a new Case, a removed Case, and a Plugin that the Pin does not hold.

A Suite can import a file that also belongs to a Plugin. Every edit of that file changes both. The message then names the file. The `inputs` of a report therefore hold the shared files of each Case.

## Sources

- [Points to Consider on Switching between Superiority and Non-Inferiority](https://www.ema.europa.eu/en/documents/scientific-guideline/points-consider-switching-between-superiority-and-non-inferiority_en.pdf) (EMA, CPMP/EWP/482/99): superiority read from a non-inferiority interval needs no correction for multiplicity.
