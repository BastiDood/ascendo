---
name: ascendo-triage-report
description: Use when updating a skill against an Ascendo Suite, interpreting a report, investigating reruns, confirming a release candidate, or choosing a report to pin.
---

# Triage a Report

Before editing a skill, follow [the Pin guide](./references/pins.md) to evaluate the current skill against the revised Suite. Use the same guide for a first Pin, a candidate confirmation, a report with `pin`, or any nonzero exit code.

Load `Skill(ascendo-glossary)` for the terms and the statistics. Use Run Scores to assess performance and pass rates to assess reliability. Use the Verdict and its precision to compare groups of Runs. Investigate possible violations immediately. If evidence holds private data that does not come from the Suite, tell the user and follow `Skill(ascendo-privacy-check)`. A single Run can establish what happened even when it cannot establish how often.

1. **Select the JSON report.** For `ascendo:run_suite`, open the linked JSON report for each Agent Runtime. For the CLI, match the ID prefix from `asc run` against `.ascendo/+local/+reports/<harness>/*-<mode>-<id>.json`. Verify `id`, `startedAt`, `mode`, and `globs` before comparing Invocations. An empty `globs` array covers the whole Suite.
2. **Check coverage.** Read `stopped.reason` when present (`interrupt`, `rate_limit`, or `error`). Completed and Blocked Runs count toward Verdicts. Each `verdicts[]` entry lists the Case IDs without a counted Run on either side in `excluded`. The next `asc run` keeps the completed Runs and adds the missing ones.
   - **Check Grader requirements.** Inspect the absolute Failure Limits and `cases[].enforcement.comparisons`. Identify each comparison by `grader`, `source`, `policy`, and `limit`. Read `decision` before interpreting the result.
     - `cleared` removes an inherited requirement.
     - `passed` and `failed` give the observed Change in `change`.
     - `unattainable` counts as a failure. The observed Change is `change`. The greatest possible Change at this Baseline pass rate is `ceiling`. Even if every Plugin Run passed, the Grader would miss the requirement. Ask the user before changing it.
     - `unresolved` gives the cause in `reason`. Check the missing Runs or the selected Pin. Never infer pass rates from errored Runs.
3. **Read each Role in `verdicts[]`.** Check `verdict` for each `role`. `measured` holds the numbers when `cases` is positive. Compare its `estimate`, `interval.lower`, and `interval.upper` with `-margin`. Treat `INCONCLUSIVE` as unresolved. Use `measured.detectable` to plan the next evaluation. Read `pin.plugin[]` separately for regressions against the Pin when present.
4. **Read `verdicts[].waves.reason`.** A stop before the planning decision can leave `waves` absent.
   - `reached` or `fell-short`: check whether `measured.detectable` is small enough for the smallest change that matters.
   - `max-runs`: recommend `asc run full` after `lite`. For a `full` report, suggest raising `maxRuns` to `needed`.
   - `needs-cases`: use `Skill(ascendo-write-case)` to add distinct Cases. More Runs of the existing Cases would not reach the target.
5. **Inspect `cases[]` by `id`.** Use the `SATURATED` flag, pass rates, and Triggers to prioritize investigation. They leave the Verdict and exit code unchanged.
   - `SATURATED`: a Target averages at least 0.9 without the plugin. Read `flags[].kind` for the flag and `baselineMean` for that average. Keep its Role for this report. For the next evaluation, use `Skill(ascendo-eval-suite-designs)` to decide whether to move it to the Canaries and replace it with a harder Target.
   - **Find pass rate drops.** Compare `passes / runs` in `plugin.summary` against `baseline.summary` and the matched Pin when available. Skip a comparison if either denominator is zero. Investigate drops from above half to half or less first. Count errors separately as `finished - runs`.
   - **Compare Graders.** Match `baseline.graders[]` and `plugin.graders[]` by `id` within each Case. If a Grader is missing from either Condition, report the available evidence and skip the comparison. Compare the Plugin pass rate (`summary.passes` over `summary.runs`) and mean score (`summary.mean`) against their Baseline values separately. Partial credit can raise the mean even when the pass rate falls. Treat these differences as observations about the Plugin Set unless an enforcement policy requires them.
   - **Check each Trigger.** Inspect `triggers.expected[]` and `triggers.unexpected[]`. Divide `fired` by `triggers.runs` when positive. It counts the Runs that received the message of the Case. An expected Trigger below that count missed some Runs. Those Runs still count toward the Verdict. Compare `firedMean` with `skippedMean` only when both exist. An empty group has no mean. Different inputs can prompt the agent to fire a Trigger. A score gap alone cannot establish causation.
   - **Check a Case with `after`.** `enforcement.blocked` lists the Plugin Attempts that never got the message of the Case. Each has `status: "blocked"`. One of them fails `asc run`. The last entry of `messages[]` names the earlier Case. Its `checks` show the Grader that ended the Run. Fix that message first. Blocked Baseline Runs only score 0. If there are many of them, the gain mostly repeats the gain of the earlier Case. `messages[].triggers` lists what fired at each message.
6. **Read individual Runs.** Filter `runs[]` by `case` and `condition`. Inspect `status`, `attempt`, and `graders[]` to distinguish errors from failed checks. Preserve evidence of violations on errored Runs even though they do not count toward the Verdict. Use `Skill(ascendo-eval-suite-designs)` for Cases and Graders that do not discriminate.
   - For a Case whose message depends on an earlier reply, use `Skill(ascendo-glossary)` to verify the premise. Do this even for passing Runs.
   - Inspect each Grader with `score < 1`. For a Blocked Run, read `checks` of its last message instead. Its own Graders never saw a reply. In a Completed Run, only `zeroOnFailure` forces a zero Run Score. Check the absolute failure limit before treating a miss as a breach. Check the rationale or votes and the action itself before calling it a violation. Report the Case ID, Condition, attempt, and supporting evidence for each violation even if the Role improved. Pass rate comparisons can be enforced by the configured Grader requirements.
7. **Trace reruns.** Read [the rerun reasons](./references/reruns.md) for unexpected cost or a nonempty `disclosed` in `runs[].messages[]`.
