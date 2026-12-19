# Scoring

This subsystem turns the Grader scores of the Runs into scores, Verdicts, and the plan of the Waves. Read the [subsystem architecture](./ARCHITECTURE.md) before you change a score, a Verdict, or the Waves.

- After a change of the Verdicts or the Waves, run `pnpm --filter @ascendo/runner simulate:calibration`. It fails when the entire 95% interval for a false-Verdict rate lies above 2.5%. The unit tests cannot show such a drift.
- The planner decides the Second Wave once. Never let it decide again after a Wave. A stop that follows the estimate inflates the false Verdicts.
