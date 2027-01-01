# Pins

## Update a Skill

1. **Update the Suite first.** Use `Skill(ascendo-write-case)` to cover the intended change. Specify which Targets must improve and what existing behavior the Canaries must preserve.
2. **Check the unchanged skill.** Run `asc run lite`. Inspect the Runs for the expected failure. Rule out setup and Grader errors. A new or revised Case cannot produce a historical regression on its own. If it passes, verify that the skill met the requirement. Keep useful coverage even if no skill edit is needed.
3. **Establish the reference.** Run `asc run full` without globs on the accepted plugin version. Review coverage and results for each Agent Runtime. Present the report ID, known failures, and limitations. Follow the promotion steps below before editing the skill. This Pin records the starting point on the revised Suite. It does not waive failures.
4. **Keep the Suite fixed.** Follow the candidate workflow below. Run `asc run lite` after each skill edit. If a Case needs correction, return to the original skill and repeat the evaluation and Pin steps on the corrected Suite.

## Change the Model

Recalibrate before anything else when the model of an agent changes. Never edit the plugin or the Suite in the same step. Nobody could then tell the model from the edit.

1. **Restore the pinned state.** Check that the plugin and the Suite match the current Pin. Set aside any other edit.
2. **Change only the model.** Write the full ID of the new model in `+config.ts`, such as `claude-opus-5-6`. Never write an alias such as `opus`. Change the agent model and the Judge model one at a time. A new Judge model leaves every Case with a Judge out of the Pin comparison.
3. **Run the whole Suite.** Use `asc run full` without globs. A new model ID starts new Runs in both Conditions by itself. If the Suite used an alias, add `--refresh all`. The alias can have moved between stored Runs. `runs[].messages[].session.model` gives the model that each Session used.
4. **Compare with the old Pin.** `pin.changes` lists the setting `model`. Expect `SUSTAINED` for the Canaries. A better model can also raise the Targets a little. A `REGRESSED` Role comes from the model because the plugin did not change. Exit code 2 is then a finding about the model. Tell the user which Cases lost credit.
5. **Read the Baseline.** A better model raises it too. The Plugin Effect can shrink. A Target can become `SATURATED`. Suggest harder Targets after the next step.
6. **Pin the recalibration first.** Present the report. With authorization, follow the promotion steps below. Commit the Pin together with the new model.
7. **Then edit the plugin.** Every later comparison reads the new Pin.

## Confirm a Release Candidate

1. **Check the reference.** Verify that the Pin covers the intended Suite and plugin version. For a first Pin, follow the reference step above. Without a Pin there is no historical comparison.
2. **Iterate with reuse.** Try edits with `asc run lite` or `asc run full`. Narrow the Cases with globs as needed. Resolve failures within the requested scope. Identify the candidate to confirm. Choosing the highest score across edits can select a lucky sample. A cached `full` can reuse the very Runs that favored it.
3. **Confirm once the candidate is fixed.** Preserve the evidence behind earlier findings. Hold the plugin, Suite, and settings fixed. Run `asc run full --refresh all` without globs. Refresh replaces the stored Runs of both Conditions. It leaves the Pin intact. Verify the new histories before interpreting the results. Confirm any later revision afresh.
4. **Review the fresh evidence.** Check the intended improvements against the Pin and inspect Canaries for degradation. Resolve failed Grader requirements. Treat `INCONCLUSIVE` as unresolved wherever the decision depends on that comparison. Recommend the confirmation report for promotion only when the evidence meets the agreed criteria.

## Comparisons

For each Agent Runtime, check `pin.report` against the intended reference and inspect `pin.changes` for input changes. Summarize each available comparison by `role`.

| JSON             | Question                                                                                                         |
| ---------------- | ---------------------------------------------------------------------------------------------------------------- |
| `verdicts[]`     | Does the current plugin help relative to current Baseline Runs without it?                                       |
| `pin.plugin[]`   | Did new Plugin Runs regress against pinned Plugin Runs? Only this historical comparison can trigger exit code 2. |
| `pin.baseline[]` | Did the no-plugin Baseline drift since the Pin? Investigate shared changes such as a new Agent Runtime version.  |

A Pin comparison reads only new Runs: those that did not end with a Session of the Pin. A Case after an edited message counts even when its Attempt resumed after a pinned reply. Every Case supplies the same number of Runs. `excluded` lists the Cases that have too few. With `cases: 0`, the reporters say "No new Attempts since this Pin." A Role is absent when the Pin has no Run of its Cases in that Condition. The Baseline of Canaries that always passed is an example. `REGRESSED` against a Pin needs a loss beyond 10 percentage points.

Compare counted `cases`, `excluded` IDs, `attempts`, and completed Run counts on both sides. Investigate errors, conflicts, score drops, and individual violations even on exit 0. Treat `INCONCLUSIVE` as unresolved. Explain which findings block a recommendation and what evidence would resolve them.

| Exit Code | Meaning                                                                 | What to Do                                                                                                           |
| --------- | ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `130`     | Ctrl+C interrupted the `asc run`. This code wins over every other code. | Run again.                                                                                                           |
| `3`       | A Grader requirement failed or a Plugin Run was Blocked.                | Check the reported policy and evidence even if the Verdict is `SUSTAINED`. Fix a Blocked Run at its earlier message. |
| `2`       | The Plugin Runs of a Role `REGRESSED` against the Pin.                  | Read the Cases with the largest drop. Identify the edit to fix or revert.                                            |
| `4`       | Unresolved evidence.                                                    | Check for incomplete Runs, a missing Pin, unmatched Cases, or missing Grader tallies.                                |
| `5`       | A Pin conflict remains.                                                 | Separate Case edits from plugin edits.                                                                               |
| `1`       | Command failure, stop, or errored Run.                                  | Read the error and stop reason. Fix the cause of each errored Run. Run again.                                        |
| `0`       | No check blocked the Invocation.                                        | Review the evidence before accepting the candidate.                                                                  |

Code 130 comes first. Code 1 comes second. For the other codes, the order is 3, 2, 4, 5, then 0 across all Agent Runtimes. A Pin cannot waive a failed Grader requirement.

Review `pin.changed` separately. These new or redefined Cases lack a historical comparison. They can still count in `verdicts[]`. Check the prompt and overrides, start state, Plugin Set, Server Set, Fake Servers, and Graders. For a Case with `after`, check the earlier prompts and their blocking Graders too. Compare each Grader's effective weight and `zeroOnFailure`. Check each Judge's rubric, effective Vote count, and active judge Harness settings and overrides. Enforcement alone preserves the comparison. Check source edits separately. An uncached Code Grader makes every file in `+graders/` count including Judge front matter.

For each matched `cases[]` entry, look up `pin.cases[id]` by its full Case ID. With positive `runs`, the pinned mean ranges from `total / runs` to `totalUpper / runs`. An absent `totalUpper` makes the mean exact for these Runs. Use `details.passes / runs` for the pass rate when available. Match `details.triggers` to the current Triggers by `plugin`, `kind`, and `name`. A missing `details` leaves only the score tally. Never infer pass counts from fractional scores.

## Promote an Accepted Report

Never pin automatically. Verify `mode: full`, empty `globs`, no `stopped` field, and no `errored` or `interrupted` entry in `runs[]` for every intended Agent Runtime. After a Session error or an exhausted Vote, run `asc run full` again without `--refresh` to reuse completed work. A report with Blocked Runs can be pinned. Tell the user about them first. Run `asc pin set <harness-id> <report-id>` or call `ascendo:set_pin` only with authorization to promote that report. Use the configured Agent Runtime ID and a report ID prefix that is unique across retained Pins and local reports for that Agent Runtime. One Invocation shares its ID across Agent Runtimes. Promote each separately. With no ID, `asc pin set <harness-id>` chooses the latest eligible local report by start time. Pass the ID you reviewed to select it explicitly.

Inspect `asc pin list <harness-id>` or call `ascendo:list_pins` to verify the selection. Commit the new snapshot and `+current` under `.ascendo/+pins/<harness-id>/`. Follow `Skill(ascendo-privacy-check)` before you share the rest of `.ascendo/`. Review Agent Runtime settings and relative paths before sharing. With authorization, pass the ID of a retained Pin to `asc pin set <harness-id> <report-id>` to restore it. The retained Pin takes priority over a local report with the same ID. This works after `asc clean`.

Match `pin.graders[caseId]` by Condition and Grader ID. Check completed Run counts on both sides. Report Changes Since Pin separately for the Baseline, the Plugin, and the Plugin Effect. A stronger Baseline alone can reduce the Plugin Effect. Check both mean score and pass rate. Only full credit counts as a pass. Leave missing comparisons unavailable. A Grader's Change does not establish a Role Verdict.

## Conflicts

A Case conflicts with the Pin when both its definition and a plugin input its pinned Runs observed have changed. Ascendo then cannot tell what the plugin edit did to that Case. A conflict alone gives exit code 5 for `asc run`. A conflict blocks promotion for that Agent Runtime.

To preserve both comparisons, recommend the following steps.

1. Restore the pinned version of the plugin.
2. Run `asc run full` on the revised Suite. Review the report and follow the promotion steps above.
3. Apply the plugin edit again and confirm it against the new Pin.

If the Suite imports a file from the plugin, every edit to it changes both at once. The conflict message names the path. If only the Suite needs it, list it in `.ascignore`. If the plugin needs it, remove the import from the Suite.
