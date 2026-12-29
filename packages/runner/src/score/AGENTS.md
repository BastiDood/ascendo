# Scoring

This subsystem turns the Grader scores of the Runs into scores and Verdicts. Read the [subsystem architecture](./ARCHITECTURE.md) before you change a score or a Verdict.

- After a change of the Verdicts or the Scheduler, run `pnpm --filter @ascendo/runner simulate:calibration`. It fails when the entire 95% interval for a false-Verdict rate lies above 2.5%. The unit tests cannot show such a drift.
- Never count two Cases with the same Root Case as two results of one Attempt. One bad reply can fail both.
- Use the complete Attempts requested by the Scheduler. Never search earlier depths for a Verdict after a Canary loss adds Baselines.
- Never choose the stakes from the scores of a real Suite. The limit of false Verdicts holds only for stakes that nobody fitted to the result.
