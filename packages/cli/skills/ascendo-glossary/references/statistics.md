# Verdict Statistics

## Grader Requirements

Comparisons use completed Grader tallies for each Case. Let $P$ be the Plugin pass rate and $B$ the Baseline pass rate. Let $P_0$ and $B_0$ be the rates from the matched Pin. The Plugin Effect is $P-B$.

- `enforcement.maxFailureRate: { failures, per }` allows at most `failures / per` of the final planned Plugin Attempts to fail. A Grader fails an Attempt when its score is below 1. This check uses the planned Plugin sample, including incomplete Attempts as evidence still needed.
- `enforcement.baseline.minPassRateChange: { passes, per }` passes when $P-B \ge \text{passes}/\text{per}$. If $B+\text{passes}/\text{per}>1$, the requirement is unattainable for the observed Baseline rate.
- `enforcement.pin.maxPassRateDrop: { passes, per }` passes when $P_0-P \le \text{passes}/\text{per}$.
- `enforcement.pin.maxEffectDrop: { passes, per }` passes when $(P_0-B_0)-(P-B) \le \text{passes}/\text{per}$. If $1-B$ is below the pinned Plugin Effect minus the allowed Drop, even a perfect Plugin cannot pass.

Each ratio uses safe integer fields and a positive `per`. The first comparison accepts a signed threshold from -1 through 1. The Pin thresholds range from 0 through 1 for pass rate and from 0 through 2 for Plugin Effect. The ratios normalize to fractions.

These comparisons are per Grader and Case. They do not weight or pool results across Cases. A Pin comparison uses only the current Pin and a matched Case definition. It uses completed tallies from both sides of the comparison. A missing reference, an unmatched Case, or an incomplete required current tally is unresolved. A requirement never changes scoring, Verdicts, caching, or Waves.

Changing only an enforcement value can reuse cached Grader evidence. Regrade cached evidence when the Grader logic or relevant inputs changed. A fresh independent validation may be needed to calibrate a threshold. Reused Runs are not independent evidence.

Ascendo compares each Case with itself: it takes the score with your plugin minus the score without it. The Verdict of a Role depends on the mean of these differences and on a 95% interval around that mean. Targets and Canaries get separate Verdicts.

## The Verdict

For each Case $i$, let $d_i$ be the average Run Score of its completed Plugin Runs minus that of its completed Baseline Runs. A Case lacking a finished Run on either side is not counted and appears under `excluded`. Let $N$ be the number of Cases left. The estimate is the mean difference $\bar{d}$:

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

Let $s_d$ be the sample standard deviation of the $d_i$. Let $t_{0.975, N-1}$ be the 0.975 quantile of the t distribution with $N - 1$ degrees of freedom. For independent Cases, $[L, U]$ combines two 95% intervals and is clipped to $[-1, 1]$:

- **Paired $t$ interval** over the Cases: $\bar{d} \pm t_{0.975, N-1} s_d / \sqrt{N}$. It captures how much the Cases differ from each other and thus requires at least two Cases.
- **Newcombe interval** over all Runs of each side pooled together. It captures the random variation from Run to Run. It stays wide when every Run passes or every Run fails.

$[L, U]$ spans both. A Verdict therefore never claims more than either one supports. For example, if every Canary passes every Run on both sides, the paired interval shrinks to a single point. The Newcombe interval then decides. With 12 such independent Canaries, $L = -0.096$ and the Verdict is `SUSTAINED`. With 8, $L = -0.138$ and the Verdict is `INCONCLUSIVE`.

`detectable` is a planning estimate of the smallest true effect past the bound $-\delta$ that the test would catch 80% of the time. It uses a normal approximation. Let $h$ be the longer half of the interval. Let $z_p$ be the $p$ quantile of the standard normal distribution:

$$
h = \max\left(\bar{d} - L, \; U - \bar{d}\right) \qquad \text{detectable} = h \left(1 + \frac{z_{0.8}}{z_{0.975}}\right) \approx 1.43 \, h
$$

A large `detectable` means the Role needs more Cases.

## Precision

Let $K$ be the number of Runs per Case on each side. Let $\sigma_b^2$ be the variance of the true $d_i$ across Cases. Let $\sigma_w^2$ be the variance that Run-to-Run noise adds to one $d_i$ when $K = 1$. The variance of $\bar{d}$ is:

$$
\operatorname{Var}(\bar{d}) = \frac{1}{N} \left(\sigma_b^2 + \frac{\sigma_w^2}{K}\right)
$$

- More Runs shrink only the $\sigma_w^2 / K$ term. More Cases shrink both terms.
- Cases whose scores rise and fall together count for less than their number suggests. Variants of one scenario do this. So do Cases that continue the same recorded Conversation.
- More Graders add no samples because they all grade the same Run. Partial credit still tells you more than a single pass or fail.

## Run Planning

`asc run lite` runs one Wave with 3 Runs per Case on each side. `asc run full` can add one more Wave per Role. Wave planning uses the comparison of Plugin Runs with Baseline Runs. The Pin comparison uses the Runs that this plan produces.

1. After the first Wave, Ascendo checks each Role once. A new plan stops if fewer than two Cases count, if shared starts make the target impossible, or if `detectable` is 0.1 or less.
2. Otherwise, Ascendo splits the spread of the $d_i$ into $\sigma_b^2$ and $\sigma_w^2$. It predicts the interval for a larger $K$ while holding any bound across starts fixed. The second Wave brings each Case up to the smallest number of Runs that reaches the target. If every prediction misses the target, the Role still goes to `maxRuns`. The First Wave can overestimate the spread.
3. There is no third Wave. The Verdict uses every finished Run once. Deciding again after each Wave would make false Verdicts more likely.

Read `verdicts[].waves.reason` in the JSON report for each Role that reached a planning decision.

| Reason        | Meaning                                                                                                  |
| ------------- | -------------------------------------------------------------------------------------------------------- |
| `reached`     | The estimated detectable effect is 0.1 or smaller.                                                       |
| `fell-short`  | The second Wave ran its predicted Runs below `maxRuns`. The Verdict still fell just short of the target. |
| `max-runs`    | The Role hit `maxRuns`. More Runs would reach the target.                                                |
| `needs-cases` | The Role needs Cases with distinct starts to reach the target.                                           |

Use `waves.needed` to estimate the smallest number of Runs per Case that would reach the target. `max-runs` always includes it. `fell-short` includes it when such a number exists. This prediction uses the spread of completed Runs. Ascendo does not schedule those Runs automatically.

## Shared Recordings

When Cases share a first Turn, the Verdict interval also covers uncertainty across distinct starts. A standalone Case counts as one start. A shared first Turn counts as one start across all its branches. One shared start leaves the full interval $[-1,1]$. Every Case keeps its weight in the estimate.

Let $\mu_d$ be the expected mean change. For $G$ independent starts and $N$ Cases, let $S_g$ sum the differences under start $g$. Let $M$ be the largest group size. For $j=0,\ldots,\lceil\log_2(\sqrt G)\rceil$, set $c=M2^j$ and $a=0.025/((j+1)(j+2))$. The bound across starts intersects the intervals $[B_c(S,a),-B_c(-S,a)]$ from these scales.

$$
B_c(S,a)=\frac{Gc}{N}\left[\left(a\prod_g(1+S_g/c)\right)^{1/G}-1\right]
$$

The factors are nonnegative. Independence and the arithmetic-geometric mean inequality bound the expected product by $(1+N\mu_d/(Gc))^G$. Markov's inequality gives the bound above. The error allowances sum to at most 2.5% per tail. Dependence across starts and selective errors can undermine coverage.

## Pinned Comparisons

The comparison with the Pin works the same way. The only difference is that the pinned Runs take the place of the Baseline Runs. Both Roles use one test with $\delta = 0.1$:

- `REGRESSED` when $U < -0.1$. A Plugin regression against the Pin gives exit code 2 unless a stop or a failed Grader requirement takes precedence.
- `IMPROVED` when $L > 0$.
- `SUSTAINED` when $L > -0.1$.
- `INCONCLUSIVE` otherwise.

At the regression threshold, the nominal one-sided false alarm rate is 2.5% per Role. Shared Recordings and reused Runs can change that rate. Read the interval to see which drops the evidence rules out. Use `detectable` for planning.

## Reused Runs

Ascendo reuses the stored Plugin Runs of a Case only when at least 3 of them finished. If you edit a plugin file that none of them opened, Ascendo keeps them. They then say nothing about your edit. With 3 Runs, the worst-case bias from this reuse is 0.105 of the score. In that worst case, a true drop of about 0.2 can still show as `SUSTAINED`.

## Judge Votes

Let $n$ be the odd number of votes of a Judge. Let $e$ be the chance that a single vote is wrong. If votes err independently, the majority fails when more than half of them err:

$$
P(\text{majority wrong}) = \sum_{k = (n + 1) / 2}^{n} \binom{n}{k} e^k (1 - e)^{n - k}
$$

For $n = 3$ this is $3e^2 - 2e^3$. For $e = 0.1$ it is 0.028 with 3 votes and 0.0086 with 5 votes.

Additional votes reduce only random mistakes. Every ballot from one model on one rubric shares the same bias, which no number of extra votes removes.
