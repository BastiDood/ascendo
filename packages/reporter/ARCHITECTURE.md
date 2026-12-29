# Reporter Contract

A saved report must explain the same outcome as the live Invocation even after the Suite changes or the Store disappears. The Runner owns persistence. Interpretation depends only on validated JSON and must work in Node and the browser. An absent value carries less information than a measured zero. Inventing a default can reverse a comparison.

## Identity and Scope

`version` identifies the format. `id` is a random 32-character lowercase hexadecimal ID shared by the Harnesses of one Invocation. Pair it with the Harness to identify one report. `startedAt` is the Invocation start. `suite`, `mode`, and `globs` identify the selection. Empty globs mean the whole Suite.

`settings` records `concurrency`, `votes`, `maxRuns`, and the IDs, Runtimes, and resolved Suite defaults of `run` and `judge`. Overrides apply only to their own Sessions. `attemptLimit` gives the effective Mode limit. `versions` gives the current versions of both Harnesses. `stale` groups Version Mismatches by Condition and gives affected and finished counts with the other versions. A warning does not disqualify a Run.

An inconclusive Role at its limit can have `insufficientCases`. This means even full Plugin credit against zero credit on every requested Baseline would fall short at `maxRuns`. A missing flag makes no claim that another Attempt would settle the comparison. An `interrupted` Role has an unfinished request even if its Plugin Runs reached the limit. Its Verdict remains inconclusive.

## Runs and Evidence

Every entry of `runs` identifies its `case`, `condition`, `attempt`, and `status`. An `interrupted` Run makes no claim about how far it got. Its optional `voteError` identifies the `judge`, `vote`, zero-based `retry`, and `reason` when the Judge returned no valid Vote within its retry limit. This locates the final Session log without storing the rejected output. This can also affect Runs that need the same Blocking Grader. Such a Run supplies no score. It fails the command and prevents a Verdict or Pin even when no Harness stopped. A `completed`, `blocked`, or `errored` Run retains its `messages`, `graders`, `score`, `passed`, `observed`, `versions`, and `stale`. Missing `changes` can mean that the machine received only the results. An empty list establishes no final file changes.

- `messages` starts at the Root Case and ends at the reply that finished or ended the Run early. Shared Sessions recur across Runs. Each message identifies its `case`, `id`, `directory`, `session`, `judgeSessions`, and `triggers`. Earlier `checks` explain blocking. The Case's own grades belong in `graders`.
- A `check` keeps its original `value` and optional `rationale`. A Boolean is a decision. A number is a measurement. A `null` is Unavailable. Both Fail and Unavailable score zero. A `judge` retains individual `votes` and their rationales. The length gives the effective count. Session and grade `reused` flags are independent.
- `pessimized` records the Plugin and reason. `file` and `unexplained` include a `cause` with redacted `text` and `kind` of `call` or `output`. `disclosed` records `hooks` or `script`. The latter includes `files` and a cause. Warnings cover the whole Run. A Pessimization widens invalidation. A Disclosure warns that an incomplete declaration can leave stale Evidence.
- A Session can report `model`, `outcome`, `turns`, `durationMs`, `firstTokenMs`, `contextWindow`, `errors`, `costUsd`, and `usage` by model. The Invocation's `cost` separates `agent` and `judge` totals. Count only new spending including work later interrupted. Repeated cumulative results contribute only their increments. Summing the displayed Runs would double count shared replies and charge again for reuse. Each category reports input, output, cache creation, and cache read tokens. Omit its dollar total when any price is missing.

## Cases and Roles

`cases` lists each Case once. `before` gives its predecessors. `roles` keeps Targets separate from Canaries. A summary needs Counted Runs. A Blocked Target contributes zero even though no check saw the missing reply. A Blocked Canary supplies no score. An Errored Run keeps diagnostics outside the summaries.

**Triggers.** `checked` identifies the kinds that can be unexpected. Count `fired` over Completed Plugin `runs` for the Case's own message. `firedMean` and `skippedMean` require observations in their respective groups. Their difference can reflect which Runs fired the Trigger. It cannot establish a causal effect.

**Reuse.** `reuse` explains each Condition from the first gap after the longest usable continuation. A shorter or Blocked Attempt must not hide that gap.

| Reason                    | Interpretation                                                                                                                                                                  |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `reused`, `new`, `forced` | Stored Attempts hold, the Chain is new, or `--refresh` replaced the Attempts.                                                                                                   |
| `changed`                 | `dependencies` lists differences from the closest Session as Excerpt IDs, `<plugin>:*` for Whole, or `+servers/<server>/<tool>/+handler.ts` for a handler and its dependencies. |
| `unreadable`, `errored`   | No readable record or only matching Sessions that ended in error.                                                                                                               |
| `unscored`, `stranded`    | This machine lacks Evidence for a needed grade or cannot continue an incomplete Attempt.                                                                                        |

**Enforcement.** `cases[].enforcement` separates `passed`, `failed`, `unresolved`, `cleared`, and `blocked`. Absolute findings identify the `grader`, `source`, `policy`, `limit`, and number of `runs`. `misses` and `incomplete` identify Attempts. `unavailable` distinguishes explicit missing Evidence. `interrupted` counts opportunities cut short. `comparisons` gives Baseline and Pin decisions. Signed `change` bounds use `lower` and `upper`. An Unresolved decision carries a `reason` such as `uncertain`. An `unattainable` requirement fails and gives the best possible `ceiling`.

Descriptive rates use Counted Runs on both sides. Plugin Effect subtracts Baseline from Plugin for the same metric. Changes Since Pin subtracts the pinned value from its current counterpart. A missing side precludes a Change. A Score Drop flags a lower Plugin mean against Baseline or a Pin with new Runs. A Repeated Drop needs a Baseline mean of at least 0.9 and at least three losses of 0.5 or more. Neither changes the Verdict or command outcome. `SATURATED` identifies Targets with no room to improve.

## Decisions and Pins

`verdicts` gives the test, margin, Case count, Verdict, and `attempts` used per Role. `measured` is absent at zero Attempts. Its means, `estimate`, and `interval` describe the sample used. An incomplete reference cannot supply a mean across all Cases. `confidence` applies to the intervals. `withinMargin` distinguishes a proven loss inside the margin.

`inputs` preserves Plugin digests, settings, Case definitions, Plugin Sets, shared files, Observations, and the versions behind Counted Runs and Votes. `pin` identifies the reference by ID and start time. It records input differences, `changed` Cases, and Verdicts by Condition. A missing setting omits `from` or `to`. Explicit `null` remains a value. `excluded` identifies Cases with too few new Runs. A Role absent from the pinned Condition supplies no comparison.

`pin.graders` gives matching tallies by Case, Condition, and Grader. A comparison of Plugin Effects needs both Conditions in both evaluations. `pin.cases` gives the Plugin tally and `fresh` counts per Condition. Optional `details` adds `passes` and `triggers`. `pinConflict` preserves the Harness, pinned report ID, relative Pin path, affected Cases, Plugins, and shared files even if the checkout later changes.

`stopped` records the first stop reason. When Graders fail together, `stopped.graderErrors` identifies each Case, Condition, reply, and Grader. A failed Vote also carries its number, retry, reason, and available Harness diagnostics. Consumers can locate the failure without parsing `stopped.message`. Provisional Verdicts cannot establish a command regression. An Errored Run leaves `verdicts` empty. The outcome across Harnesses retains every finding even when a higher-priority one determines the exit code.
