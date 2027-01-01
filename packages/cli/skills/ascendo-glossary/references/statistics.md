# Verdict Statistics

## Reliability

For each Case and Condition, consider every way to choose `k` distinct Runs from all Counted Runs. The fraction of choices with at least one pass is `pass@k`. The fraction with only passes is `pass^k`. Their difference is the fraction with both passes and failures. At `k = 1` the two rates coincide. One Run cannot show repeatability.

For example, four passes in five Runs give ten choices of three Runs. All ten contain a pass. Four contain only passes. Thus `pass@3` is 100% and `pass^3` is 40%. The Enforcement Policy still checks each Grader against its own requirement over the final results.

## Grader Requirements

Comparisons use the Attempts of each Grader and Case. Let $P$ be the Plugin pass rate and $B$ the Baseline pass rate. Let $P_0$ and $B_0$ be the rates from the matched Pin. The Plugin Effect is $P-B$.

- `enforcement.plugin.minPassRate: { passes, per }` and `enforcement.plugin.maxFailureRate: { failures, per }` are alternative spellings of the same constraint. Choose one. A confirmed Fail counts even on an errored Run.
- `enforcement.plugin.minResolutionRate: { resolved, per }` limits uncertainty independently. An Unavailable check remains Unresolved. For a Completed Run, read `score` as guaranteed credit and `scoreUpper` as possible credit. An omitted upper bound means the score is exact. Use the least favorable Change in each direction when interpreting a Verdict.
- `enforcement.baseline.minPassRateChange: { passes, per }` passes when $P-B \ge \text{passes}/\text{per}$. If $B+\text{passes}/\text{per}>1$, the requirement is unattainable for the observed Baseline rate.
- `enforcement.pin.maxPassRateDrop: { passes, per }` passes when $P_0-P \le \text{passes}/\text{per}$.
- `enforcement.pin.maxEffectDrop: { passes, per }` passes when $(P_0-B_0)-(P-B) \le \text{passes}/\text{per}$. If $1-B$ is below the pinned Plugin Effect minus the allowed Drop, even a perfect Plugin cannot pass.

Each ratio uses safe integer fields and a positive `per`. The first comparison accepts a signed threshold from -1 through 1. The Pin thresholds range from 0 through 1 for pass rate and from 0 through 2 for Plugin Effect.

Every limit is a rate over the Attempts that ran. `{ passes: 4, per: 6 }` and `{ passes: 2, per: 3 }` are the same limit. A requirement asks for no Attempt of its own. In `lite`, a Role can stop after one Attempt. A single failure then counts as 100%. In three Attempts the same single failure counts as one third.

These comparisons are per Grader and Case. They do not weight or pool results across Cases. A Pin comparison uses only the current Pin and a matched Case definition. Let $n$ be the number of Attempts of the Condition, $a$ the number of known Passes, and $u$ the number of Unresolved outcomes. The pass rate lies between $a/n$ and $(a+u)/n$. The Unresolved outcomes include the Attempts that a stop or an Errored Run cut off. The finding of a Plugin requirement reports their number in `interrupted`. Subtract opposite endpoints for differences. Every possible value must satisfy the requirement for Pass. If none can satisfy it, the decision is Fail. Otherwise it is Unresolved. A missing required reference or unmatched Case also yields Unresolved. A requirement never changes scoring, Verdicts, or caching.

Changing only an enforcement value can reuse cached Grader evidence. Regrade cached evidence when the Grader logic or relevant inputs changed. A fresh independent validation may be needed to calibrate a threshold. Reused Runs are not independent evidence.

## The Verdict

Ascendo compares each Case with itself: its Run Score with the plugin minus its Run Score without it, Attempt by Attempt. Targets and Canaries get separate Verdicts.

| Verdict        | Role     | Meaning                                                           |
| -------------- | -------- | ----------------------------------------------------------------- |
| `IMPROVED`     | `target` | The plugin raised the mean score.                                 |
| `SUSTAINED`    | `canary` | The mean loss is below the margin $\delta$ of 0.1.                |
| `REGRESSED`    | both     | The plugin lowered the mean score.                                |
| `INCONCLUSIVE` | both     | The Attempts prove none of these. It is no evidence of no effect. |

A report has no Verdict when a Run errored.

### Evidence

The Runs of one Conversation in one Attempt share replies. They count as one result. For Conversation $g$ with $n_g$ Cases of the Role, let $c_g$ be the mean change of these Cases. Every Case counts equally. A longer Conversation thus weighs more.

The evidence compares the mean change with a bound $m$. These symbols describe it:

- $s$ is a stake. It is the part that a product bets on each result.
- $q_s$ is the share of the evidence that starts on stake $s$.
- $x_g$ is the result of Conversation $g$. It is $\frac{c_g - m}{1 + m}$ in the evidence $E_{>m}$ that the change lies above $m$. It is $\frac{m - c_g}{1 - m}$ in the evidence $E_{<m}$ that it lies below $m$.
- $B$ is the mean of the two largest $n_g$ of the Role.
- $b_g = \max(B, n_g)$ is the base of Conversation $g$.
- $d$ is the mean of all $b_g$.
- $F_g$ is the factor of Conversation $g$ for one stake.
- $E$ is the evidence in one direction.

$$F_g = 1 + \frac{s \, n_g x_g + s^2 (b_g - d)}{d} \qquad E = \sum_s q_s \prod_g F_g$$

The product runs over every Conversation of every Attempt.

With Conversations of one size, $F_g = 1 + s \, x_g$.

A Verdict holds when its evidence reaches 40:

| Verdict     | Role     | Evidence    |
| ----------- | -------- | ----------- |
| `IMPROVED`  | `target` | $E_{>0}$    |
| `SUSTAINED` | `canary` | $E_{>-0.1}$ |
| `REGRESSED` | both     | $E_{<0}$    |

If the mean change does not lie above $m$, chance lifts $E_{>m}$ to 40 in at most 1 of 40 comparisons. This holds whenever someone reads it. Ascendo can therefore look after each Attempt. False Verdicts stay at or below 2.5% in each direction.

A stake $s$ says how large an effect the product looks for. A large one proves a large effect with few Attempts. A small one proves a small effect at all. The shares $q_s$ sum to 1:

| Evidence          | Stakes           | Shares               |
| ----------------- | ---------------- | -------------------- |
| Target, both ways | 0.3, 0.6, 0.9    | 0.1, 0.2, 0.7        |
| Canary, $E_{>m}$  | 0.4, 0.7, 0.9, 1 | 0.05, 0.1, 0.15, 0.7 |
| Canary, $E_{<m}$  | 0.25, 0.6, 0.95  | 0.1, 0.2, 0.7        |

These shares are scaled by 0.99. The remaining 0.01 goes to six smaller stakes. They start at half of the first stake of the row. Each one is half of the one before.

As a rule of thumb, 7 Targets that pass only with the plugin give `IMPROVED`. 37 Canaries that pass give `SUSTAINED`. Both numbers count Runs with different Root Cases or different Attempts. They assume that every Conversation holds the same number of Cases of the Role. A longer one costs evidence. In `full` simulations, 40 single Canaries at a pass rate of 99% needed 3.06 Attempts on average. One more Conversation with 6 Canaries raised that to 4.07.

### Reading Order

- The Verdict reads an Attempt only when every Case of the Role has a result for it.
- `lite` checks after each complete Attempt. `full` first checks after 3 Attempts. Count all Attempts toward the evidence. The first Verdict in that Mode stands. `attempts` of the Verdict tells how many it used.
- A loss can be proven and also be below the margin. The Verdict is then `REGRESSED` with `withinMargin`.

### Missing Scores

- **Blocked Target.** It scores 0.
- **Blocked Canary.** The evidence uses the score that is worst for the Verdict in question. The reported means leave the Run out. A Canary that no Plugin Attempt reached prevents `SUSTAINED`.
- **Canary without a Baseline Run.** Its Baseline counts as 1 for `SUSTAINED` and as 0 for `REGRESSED`. Each is the worst case for the Verdict that it decides. The evidence is thus never overstated. Both Modes skip optional Baselines while every Canary passes. After a loss of credit, check the Verdict with each missing optional Baseline set to 1 in both directions. Only `SUSTAINED` permits skipping them. A proven loss takes precedence even within the margin. A Case without a Baseline mean prevents a Role estimate. Skipping only the last Attempt can leave a mean from earlier Runs. Never call a missing change 0. To learn whether the plugin improves such a Case, suggest a Target.

### Interval

`measured.interval` holds every mean change $m$ that neither $E_{>m}$ nor $E_{<m}$ rules out with a value of 40. It comes from the same evidence as the Verdict. A Target is `IMPROVED` exactly when the lower bound lies above 0. Its confidence is 95% with 2.5% on each side. The upper bound stays at 1 when all Plugin Runs pass and no Baseline runs.

## Flags

`SATURATED` marks a Target whose Runs all pass in both Conditions. A Blocked or an Errored Run prevents it. It changes no Verdict and no exit code.

## Undecided Roles

More Root Cases help more than more Attempts. An Attempt repeats the same questions. A Root Case adds a new one. A flaky Canary removes more evidence than several passing ones add.

## Assumptions

- **Fixed comparison.** The 2.5% hold for one plugin, one set of Cases, and one set of Graders. They do not cover a choice among several edits, Agent Runtimes, or Pins. A reused Attempt supplies no new evidence.
- **Independent Conversations.** Only Cases with the same Root Case share replies. A provider problem that hits many Runs at once breaks this assumption.
- **One model.** Both Conditions must run on the same model. A new model ID starts new Runs in both. An alias such as `opus` moves to a newer model over time. Stored Runs from before the move then mix with new ones. `Skill(ascendo-triage-report)` has the steps for a change of the model.
- **Representative Cases.** The mix of Cases determines the question.

## Sources

The method is anytime-valid testing by betting:

- [Waudby-Smith and Ramdas (2024)](https://doi.org/10.1093/jrsssb/qkad009): the evidence for the mean of bounded scores. It holds whenever someone reads it.
- [Gao et al. (2026)](https://arxiv.org/abs/2609.32248): the same for repeated passes over a fixed benchmark with dependent groups of items.
- [Chettupalli and Dingari (2026)](https://arxiv.org/abs/2611.40028): the same for the question whether one skill helps an agent.

## Pinned Comparisons

The comparison with the Pin judges each Condition against the pinned mean score of each Case with the same evidence. It reads only new Runs: those that did not end with a Session of the Pin. A Case after an edited message counts even when its Attempt resumed after a pinned reply. Every Case supplies the same number of Runs. The comparison picks the number that reads the most Runs in total. `excluded` lists the Cases that have fewer. With none left, the report says "No new Attempts since this Pin." The comparison starts no Session.

| Verdict        | What the Evidence Proves              |
| -------------- | ------------------------------------- |
| `REGRESSED`    | The mean change lies below $-\delta$. |
| `IMPROVED`     | The mean change lies above 0.         |
| `SUSTAINED`    | The mean change lies above $-\delta$. |
| `INCONCLUSIVE` | None of these.                        |

Both Roles use $\delta = 0.1$. The pinned mean is itself a measurement of a few Runs. A smaller loss can be chance. A Plugin Condition that is `REGRESSED` gives exit code 2 unless a stop, an Errored Run, or a failed Grader requirement takes precedence. The error at the margin is at most 2.5% per Role if the pinned mean is exact. It is not. With 1 pinned and 5 new Attempts per Case, an unchanged plugin was `REGRESSED` in at most 2.4% of the simulated reports. With 20 new Attempts, it was `IMPROVED` in up to 11%.

## Reused Runs

Ascendo reuses the stored Plugin Runs of a Case when none of their Sessions used the plugin file that you edited. These Runs say nothing about your edit. A new Run could use it and behave differently. Take a Case whose Sessions use the file with probability $p$ and that has $N$ stored Attempts. None of them used it with probability $(1 - p)^N$. The pass rate of the reused Case is then off by $(1 - p)^N \cdot p \cdot |q_{\text{skip}} - q_{\text{new}}|$. Here $q_{\text{skip}}$ is the pass rate of the Runs that skip the file and $q_{\text{new}}$ that of the Runs that use the edited file. The worst case over $p$:

| $N$ Attempts | 1    | 2    | 3     | 4    | 5    |
| ------------ | ---- | ---- | ----- | ---- | ---- |
| Max Bias     | 0.25 | 0.15 | 0.105 | 0.08 | 0.07 |

A Role in `lite` can stop after one or two Attempts. A skill, agent, or file that a Case declares in `triggers` has no such bias. Its edit always reruns the Case. Ascendo cannot tell which other file a Run could have read. Declaring it is up to the author of the Case.

## Judge Votes

Let $n$ be the odd number of available votes of a Judge, $e$ the chance that a single vote is wrong, and $j$ a number of wrong votes. If votes err independently and none is Unavailable, the majority fails when more than half of them err:

$$
\Pr(\text{majority wrong}) = \sum_{j = (n + 1) / 2}^{n} \binom{n}{j} e^j (1 - e)^{n - j}
$$

For $n = 3$ this is $3e^2 - 2e^3$. For $e = 0.1$ it is 0.028 with 3 votes and 0.0086 with 5 votes.

Additional votes reduce only random mistakes. Every ballot from one model on one rubric shares the same bias, which no number of extra votes removes.
