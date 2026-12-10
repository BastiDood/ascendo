---
name: ascendo-triage-report
description: Use when interpreting the Verdicts, flags, reruns, and Pin comparison of an Ascendo report to decide the next change.
---

# Triage a Report

Load `Skill(ascendo-glossary)` for the terms and the statistics. Start with the Verdict. Next, look at why it is as precise as it is. Turn to single Runs last. One failed Run is just one sample.

1. **Find the report.** `asc run` prints a terminal summary per Agent Runtime. Its last line shows the first 8 characters of the report ID. The JSON version sits in `.ascendo/local/reports/<harness>/`. With `@ascendo/reporter-html` installed, the HTML page is in `.ascendo/local/html/harnesses/<harness>/`.
2. **Check what the report covers.** Cases under `excluded` lack a finished Run on one side and are not part of the Verdict. If the run stopped early (`interrupt`, `rate_limit`, or `error`), only completed Runs count and the Verdict can still swing either way. The next `asc run` keeps them and fills in the rest. A Case with fewer than 3 finished Plugin Runs starts its Plugin Runs over instead.
3. **Read the Verdict of each Role.** `INCONCLUSIVE` means "cannot tell yet". It does not mean your plugin has no effect. `SUSTAINED` rules out only drops larger than its `detectable`. A `lite` report is much less precise than a `full` one.
4. **Read why the Waves stopped.** The reason tells you what to do next:
   - `reached` or `fell-short`: the Verdict stands as precise as its `detectable` says.
   - `max-runs`: raise `maxRuns` to `needed`. If you ran `lite`, run `asc run full` first.
   - `needs-cases`: add Cases with `Skill(ascendo-write-case)`. More Runs will not help.
5. **Read the flags.**
   - `SATURATED`: a Target already scores 0.9 or more without your plugin. Make the Case harder. Or turn it into a Canary and add a harder Target to replace it.
   - `MISSED`: a Trigger did not fire in every finished Plugin Run. Those Runs still count toward the Verdict. Do not drop them. Fix the skill description or the prompt of the Case instead.
6. **Read single Runs.** Start with the Cases whose scores surprised you most. Look at what the agent did and which Grader failed. Then decide whether the plugin, the prompt, or the Grader is wrong. `Skill(ascendo-eval-suite-designs)` covers Cases and Graders that do not discriminate.
7. **Find out why Runs ran again.** If an `asc run` cost more than you expected, read [the rerun reasons](./references/reruns.md). Read them also when the report lists Disclosed Runs.
8. **Compare with the Pin.** Read [the Pin guide](./references/pins.md) when `asc run` exits with 1 or 2. Read it also before you pin a new report.
