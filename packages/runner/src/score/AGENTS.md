# Scoring

This subsystem turns the Grader scores of the Runs into scores and Verdicts. Read the [subsystem architecture](./ARCHITECTURE.md) before you change a score or a Verdict.

- After a change of the Verdicts or the Scheduler, run `pnpm --filter @ascendo/runner simulate:calibration`. It fails when the entire 95% interval for a false-Verdict rate lies above 2.5%. The unit tests cannot show such a drift.
- Never count two Cases with the same Root Case as two results of one Attempt. One bad reply can fail both.
- Never let a later Attempt change a Verdict. The report of the same Store would then depend on when the Developer ran the command.
- Never choose the stakes from the scores of a real Suite. The limit of false Verdicts holds only for stakes that nobody fitted to the result.
