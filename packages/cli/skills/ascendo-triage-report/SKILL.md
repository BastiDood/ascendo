---
name: ascendo-triage-report
description: Use when interpreting the Verdicts, flags, reruns, and Pin comparison of an Ascendo report to decide the next change.
---

# Triage a Report

Load `Skill(ascendo-glossary)` for the terms and the statistics. Start with the Verdict. Next, look at why it is as precise as it is. Turn to single Runs last. One failed Run is just one sample.

1. **Select the JSON report.** For each Agent Runtime, match the ID prefix from `asc run` against `.ascendo/local/reports/<harness>/*-<mode>-<id>.json`. Verify `id`, `startedAt`, `mode`, and `globs` before comparing Invocations. An empty `globs` array covers the whole Suite.
2. **Check coverage.** Read `stopped.reason` when present (`interrupt`, `rate_limit`, or `error`). Only completed Runs count. Each `verdicts[]` entry lists the Case IDs missing a completed Run on either side in `excluded`. The next `asc run` fills in missing Runs. A Case with fewer than 3 completed Plugin Runs starts its Plugin Runs over.
3. **Read each Role in `verdicts[]`.** Check `verdict` for each `role`. When `cases` is positive, compare `estimate`, `interval.lower`, and `interval.upper` with `-margin`. Treat `INCONCLUSIVE` as unresolved. Use `detectable` to plan the next evaluation. Read `pin.plugin[]` separately for regressions against the Pin when present.
   - **Check shared Recordings.** Inspect `recordings` when present in each entry of `verdicts[]`, `pin.baseline[]`, and `pin.plugin[]`. Compare `recordings.roots` (distinct first Turns per Condition) with `recordings.cases` (counted Cases that continue a Turn). Report `recordings.largest` out of the entry's `cases` to show how many counted Cases descend from one first Turn. Shared history can make their scores move together. Limit conclusions to the counted Cases. Prefer distinct starts when testing generalization. More Runs cannot reveal a failure on an absent input.
4. **Read `verdicts[].waves.reason`.** A stop before the planning decision can leave `waves` absent.
   - `reached` or `fell-short`: check whether `detectable` is small enough for the change you care about.
   - `max-runs`: raise `maxRuns` to `needed`. If you ran `lite`, run `asc run full` first.
   - `needs-cases`: add Cases with `Skill(ascendo-write-case)`. More Runs will not help.
5. **Inspect `cases[]` by `id`.** Use `flags`, pass rates, and Triggers to prioritize investigation. They leave the Verdict and exit code unchanged.
   - `SATURATED`: a Target already scores 0.9 or more without your plugin. Make the Case harder. Or turn it into a Canary and add a harder Target to replace it.
   - `MISSED`: an expected Trigger did not fire in every completed Plugin Run. Those Runs still count toward the Verdict.
   - **Find pass rate drops.** Compare `passes / runs` in `plugin.summary` against `baseline.summary` and the matched Pin when available. Skip a comparison if either denominator is zero. Investigate drops from above half to half or less first. Count errors separately as `finished - runs`.
   - **Check each Trigger.** Inspect `triggers.expected[]` and `triggers.unexpected[]`. Divide `fired` by `plugin.summary.runs` when positive. Compare `firedMean` with `skippedMean` only when both exist. An empty group has no mean. Different inputs can prompt the agent to fire a Trigger. A score gap alone cannot establish causation.
6. **Read individual Runs.** Filter `runs[]` by `case` and `condition`. Inspect `status`, `attempt`, and `graders[]` to distinguish errors from failed checks. Use `Skill(ascendo-eval-suite-designs)` for Cases and Graders that do not discriminate.
7. **Trace reruns.** Read [the rerun reasons](./references/reruns.md) for unexpected cost or a nonempty `runs[].disclosed`.
8. **Compare with the Pin.** Read [the Pin guide](./references/pins.md) when `pin` is present, when `asc run` exits with 1 or 2, or before pinning a report.
