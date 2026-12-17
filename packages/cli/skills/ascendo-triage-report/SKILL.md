---
name: ascendo-triage-report
description: Use when updating a skill against an Ascendo Suite, interpreting a report, investigating reruns, confirming a release candidate, or choosing a report to pin.
---

# Triage a Report

Before editing a skill, follow [the Pin guide](./references/pins.md) to evaluate the current skill against the revised Suite. Use the same guide for a first Pin, a candidate confirmation, a report with `pin`, or any nonzero exit code.

Load `Skill(ascendo-glossary)` for the terms and the statistics. Use Run Scores to assess performance and pass rates to assess reliability. Use the Verdict and its precision to compare groups of Runs. Investigate possible violations immediately. A single Run can establish what happened even when it cannot establish how often.

1. **Select the JSON report.** For each Agent Runtime, match the ID prefix from `asc run` against `.ascendo/local/reports/<harness>/*-<mode>-<id>.json`. Verify `id`, `startedAt`, `mode`, and `globs` before comparing Invocations. An empty `globs` array covers the whole Suite.
2. **Check coverage.** Read `stopped.reason` when present (`interrupt`, `rate_limit`, or `error`). Only completed Runs count toward Verdicts. Each `verdicts[]` entry lists the Case IDs missing a completed Run on either side in `excluded`. The next `asc run` fills in missing Runs. A Case with fewer than 3 completed Plugin Runs starts its Plugin Runs over.
   - **Check each Case for Propagated Failures.** Match each entry in `cases[].enforcement.failed` and `cases[].enforcement.unresolved` to the Plugin Run in `runs[]` by Case ID and `attempt`. Inspect the named `grader`. On an errored Run, preserve any observed failure. Treat a passing check with `propagateOnFailure` as unresolved. Flag any Case with no completed Plugin Run (`plugin.summary.runs` is 0).
3. **Read each Role in `verdicts[]`.** Check `verdict` for each `role`. When `cases` is positive, compare `estimate`, `interval.lower`, and `interval.upper` with `-margin`. Treat `INCONCLUSIVE` as unresolved. Use `detectable` to plan the next evaluation. Read `pin.plugin[]` separately for regressions against the Pin when present.
   - **Check shared Recordings.** Inspect `recordings` when present in each entry of `verdicts[]`, `pin.baseline[]`, and `pin.plugin[]`. Compare `recordings.roots` (distinct first Turns per Condition) with `recordings.cases` (counted Cases that continue a Turn). Report `recordings.largest` out of the entry's `cases` to show how many counted Cases descend from one first Turn. Shared history can make their scores move together. Limit conclusions to the counted Cases. Prefer distinct starts when testing generalization. More Runs cannot reveal a failure on an absent input.
4. **Read `verdicts[].waves.reason`.** A stop before the planning decision can leave `waves` absent.
   - `reached` or `fell-short`: check whether `detectable` is small enough for the smallest change that matters.
   - `max-runs`: recommend `asc run full` after `lite`. For a `full` report, suggest raising `maxRuns` to `needed`.
   - `needs-cases`: recommend adding Cases with `Skill(ascendo-write-case)`. More Runs will not help.
5. **Inspect `cases[]` by `id`.** Use `flags`, pass rates, and Triggers to prioritize investigation. They leave the Verdict and exit code unchanged.
   - `SATURATED`: a Target already scores 0.9 or more without the plugin. Propose a harder Target. Suggest keeping the original as a Canary if it tests behavior worth preserving.
   - `MISSED`: an expected Trigger did not fire in every completed Plugin Run. Those Runs still count toward the Verdict.
   - **Find pass rate drops.** Compare `passes / runs` in `plugin.summary` against `baseline.summary` and the matched Pin when available. Skip a comparison if either denominator is zero. Investigate drops from above half to half or less first. Count errors separately as `finished - runs`.
   - **Compare Graders.** Match `baseline.graders[]` and `plugin.graders[]` by `id` within each Case. If a Grader is missing from either Condition, report the available evidence and skip the comparison. Compare the Plugin pass rate (`summary.passes` over `summary.runs`) and mean score (`summary.mean`) against their Baseline values separately. Partial credit can raise the mean even when the pass rate falls. Treat these differences as observations about the Plugin Set.
   - **Check each Trigger.** Inspect `triggers.expected[]` and `triggers.unexpected[]`. Divide `fired` by `plugin.summary.runs` when positive. Compare `firedMean` with `skippedMean` only when both exist. An empty group has no mean. Different inputs can prompt the agent to fire a Trigger. A score gap alone cannot establish causation.
6. **Read individual Runs.** Filter `runs[]` by `case` and `condition`. Inspect `status`, `attempt`, and `graders[]` to distinguish errors from failed checks. Preserve evidence of violations on errored Runs even though only completed Runs count toward the Verdict. Use `Skill(ascendo-eval-suite-designs)` for Cases and Graders that do not discriminate.
   - For a Case whose meaning depends on earlier behavior, [verify the actual Turn](../ascendo-glossary/references/conversations.md#verify-the-premise) on first recording and every replacement, including refresh. Do this even for passing branches.
   - Inspect each Grader with `score < 1`. Only `zeroOnFailure` forces a zero Run Score. Only `propagateOnFailure` flags a Plugin failure for enforcement. Check the rationale or votes and the action itself before calling it a violation. Report the Case ID, Condition, attempt, and supporting evidence for each violation even if the Role improved. Pass rate warnings flag drops against the Baseline or matched Pin. They neither detect every violation nor enforce a release decision.
7. **Trace reruns.** Read [the rerun reasons](./references/reruns.md) for unexpected cost or a nonempty `runs[].disclosed`.
