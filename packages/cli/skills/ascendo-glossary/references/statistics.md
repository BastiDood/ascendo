# Verdict Statistics

## Grader Requirements

Comparisons use the planned sample for each Grader and Case. Let $P$ be the Plugin pass rate and $B$ the Baseline pass rate. Let $P_0$ and $B_0$ be the rates from the matched Pin. The Plugin Effect is $P-B$.

- `enforcement.plugin.minPassRate: { passes, per }` and `enforcement.plugin.maxFailureRate: { failures, per }` are alternative spellings of the same constraint. Choose one. A confirmed Fail counts even on an errored Run.
- `enforcement.plugin.minResolutionRate: { resolved, per }` limits uncertainty independently. A Completed Run with an Unavailable check earns zero credit but leaves that outcome Unresolved.
- `enforcement.baseline.minPassRateChange: { passes, per }` passes when $P-B \ge \text{passes}/\text{per}$. If $B+\text{passes}/\text{per}>1$, the requirement is unattainable for the observed Baseline rate.
- `enforcement.pin.maxPassRateDrop: { passes, per }` passes when $P_0-P \le \text{passes}/\text{per}$.
- `enforcement.pin.maxEffectDrop: { passes, per }` passes when $(P_0-B_0)-(P-B) \le \text{passes}/\text{per}$. If $1-B$ is below the pinned Plugin Effect minus the allowed Drop, even a perfect Plugin cannot pass.

Each ratio uses safe integer fields and a positive `per`. The first comparison accepts a signed threshold from -1 through 1. The Pin thresholds range from 0 through 1 for pass rate and from 0 through 2 for Plugin Effect. The ratios normalize to fractions.

These comparisons are per Grader and Case. They do not weight or pool results across Cases. A Pin comparison uses only the current Pin and a matched Case definition. For N planned Attempts, P known Passes, and U Unresolved outcomes, use the range from P/N through (P+U)/N. Subtract opposite endpoints for differences. Every possible value must satisfy the requirement for Pass. If none can satisfy it, the decision is Fail. Otherwise it is Unresolved. A missing required reference or unmatched Case also yields Unresolved. A requirement never changes scoring, Verdicts, caching, or Waves.

Changing only an enforcement value can reuse cached Grader evidence. Regrade cached evidence when the Grader logic or relevant inputs changed. A fresh independent validation may be needed to calibrate a threshold. Reused Runs are not independent evidence.

Ascendo compares each Case with itself: it takes the score with your plugin minus the score without it. The Verdict of a Role depends on the mean of these differences and on a 95% interval around that mean. Targets and Canaries get separate Verdicts.

## The Verdict

For each Case $i$, let $d_i$ be the average Run Score of its Plugin Runs minus that of its Baseline Runs. A Blocked Run scores 0. Errored Runs are left out. A Case with only errored Runs on one side is not counted and appears under `excluded`. Let $N$ be the number of Cases left. The estimate is the mean difference $\bar{d}$:

$$
\bar{d} = \frac{1}{N} \sum_{i=1}^{N} d_i
$$

Let $[L, U]$ be the 95% interval around $\bar{d}$. Let $\delta$ be the margin of the Role: $\delta = 0$ for Targets and $\delta = 0.1$ for Canaries.

| Role     | Question                                         | Verdict When the Answer Is Yes |
| -------- | ------------------------------------------------ | ------------------------------ |
| `target` | Does the plugin help at all?                     | `IMPROVED` when $L > 0$        |
| `canary` | Does the plugin cost less than 0.1 of the score? | `SUSTAINED` when $L > -0.1$    |

The Verdict is `REGRESSED` when $U < -\delta$. In every other case it is `INCONCLUSIVE`.

- `INCONCLUSIVE` means the Suite cannot tell yet. It does not mean your plugin has no effect.
- A Canary can never show that your plugin has no effect. It can only show that the cost stays below $\delta$.

Let $s_d$ be the sample standard deviation of the $d_i$. Let $t_{0.975, N-1}$ be the 0.975 quantile of the t distribution with $N - 1$ degrees of freedom. $[L, U]$ combines two 95% intervals and is clipped to $[-1, 1]$:

- **Paired $t$ interval** over the Cases: $\bar{d} \pm t_{0.975, N-1} s_d / \sqrt{N}$. It captures how much the Cases differ from each other and thus requires at least two Cases.
- **Newcombe interval** over all Runs of each side pooled together. It captures the random variation from Run to Run. It stays wide when every Run passes or every Run fails.

Ascendo spans both intervals. With one Case it uses Newcombe alone. For example, if every Canary passes every Run on both sides, the paired interval shrinks to a single point. The Newcombe interval then decides. After the First Wave of three Runs per Condition for 12 such Canaries, $L = -0.096$ and the Verdict is `SUSTAINED`. With 8, $L = -0.138$ and the Verdict is `INCONCLUSIVE`.

`detectable` is the Verdict estimate of the smallest true effect past the bound $-\delta$ that the test would catch 80% of the time. It uses a normal approximation. Let $h$ be the longer side of the Verdict interval before clipping. Let $z_p$ be the $p$ quantile of the standard normal distribution:

$$
h = \max\left(\bar{d} - L, \; U - \bar{d}\right) \qquad \text{detectable} = h \left(1 + \frac{z_{0.8}}{z_{0.975}}\right) \approx 1.43 \, h
$$

Compare `detectable` with the change that matters to the User. Check the Wave stop reason before recommending more Runs or Cases.

## Precision

Assume independent Cases and independent repetitions within each Condition for this planning approximation. Let $K$ be the number of Runs per Case on each side. Let $\sigma_b^2$ be the variance of the true $d_i$ across Cases. Let $\sigma_w^2$ be the variance that Run-to-Run noise adds to one $d_i$ when $K = 1$. The variance of $\bar{d}$ is:

$$
\operatorname{Var}(\bar{d}) = \frac{1}{N} \left(\sigma_b^2 + \frac{\sigma_w^2}{K}\right)
$$

- More Runs shrink only the $\sigma_w^2 / K$ term. More Cases shrink both terms.
- Cases whose scores rise and fall together count for less than their number suggests. Variants of one scenario do this. So do Cases that follow the same opening.
- More Graders add no samples because they all grade the same Run. Partial credit still tells you more than a single pass or fail.

## Run Planning

`asc run lite` runs one Wave with 3 Runs per Case on each side. `asc run full` can add one more Wave per Role. Wave planning uses the comparison of Plugin Runs with Baseline Runs. The Pin comparison uses the Runs that this plan produces.

1. After the First Wave, Ascendo checks each Role once. A new plan stops if fewer than two Cases count or if `detectable` is 0.1 or less.
2. Otherwise, Ascendo splits the spread of the $d_i$ into $\sigma_b^2$ and $\sigma_w^2$. It predicts the interval for a larger $K$. The second Wave brings each Case up to the smallest number of Runs that reaches the target. If every prediction misses the target, the Role still goes to `maxRuns`. The First Wave can overestimate the spread.
3. There is no third Wave. The Verdict uses every finished Run once. Deciding again after each Wave would make false Verdicts more likely.

Read `verdicts[].waves.reason` in the JSON report for each Role that reached a planning decision.

| Reason        | Meaning                                                         |
| ------------- | --------------------------------------------------------------- |
| `reached`     | `detectable` is 0.1 or smaller.                                 |
| `fell-short`  | The plan ended below `maxRuns`. `detectable` still exceeds 0.1. |
| `max-runs`    | The Role hit `maxRuns`. More Runs would reach the target.       |
| `needs-cases` | The Role needs more distinct Cases to reach the target.         |

Use `waves.needed` to estimate the smallest number of Runs per Case that would reach the target. `max-runs` always includes it. `fell-short` includes it when such a number exists. This prediction uses the spread of the counted Runs. Ascendo does not schedule those Runs automatically.

## Conversations

Every Run of a Case with `after` sends its Conversation from the first message. A bad reply thus costs one Run and not every Run after it. This keeps the Runs independent as the interval assumes. A Blocked Run counts as a score of 0. An errored Run counts as nothing.

## Pinned Comparisons

The comparison with the Pin works the same way. The only difference is that the pinned Runs take the place of the Baseline Runs. Both Roles use one test with $\delta = 0.1$:

- `REGRESSED` when $U < -0.1$. A Plugin regression against the Pin gives exit code 2 unless a stop or a failed Grader requirement takes precedence.
- `IMPROVED` when $L > 0$.
- `SUSTAINED` when $L > -0.1$.
- `INCONCLUSIVE` otherwise.

At the regression threshold, the nominal one-sided false alarm rate is 2.5% per Role. Reused Runs can change that rate. Read the interval to see which drops the evidence rules out. Use `detectable` for planning.

## Reused Runs

Ascendo reuses the stored Plugin Runs of a Case when none of them used the file that you edited. These Runs say nothing about your edit. A new Run could still open the file and behave differently. With 3 Runs, the worst-case bias from this reuse is 0.105 of the score. In that worst case, a true drop of about 0.2 can still show as `SUSTAINED`.

## Judge Votes

Let $n$ be the odd number of votes of a Judge. Let $e$ be the chance that a single vote is wrong. If votes err independently, the majority fails when more than half of them err:

$$
P(\text{majority wrong}) = \sum_{k = (n + 1) / 2}^{n} \binom{n}{k} e^k (1 - e)^{n - k}
$$

For $n = 3$ this is $3e^2 - 2e^3$. For $e = 0.1$ it is 0.028 with 3 votes and 0.0086 with 5 votes.

Additional votes reduce only random mistakes. Every ballot from one model on one rubric shares the same bias, which no number of extra votes removes.
