# Verdict Statistics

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

Let $s_d$ be the sample standard deviation of the $d_i$. Let $t_{0.975, N-1}$ be the 0.975 quantile of the t distribution with $N - 1$ degrees of freedom. $[L, U]$ combines two 95% intervals and is clipped to $[-1, 1]$:

- **Paired $t$ interval** over the Cases: $\bar{d} \pm t_{0.975, N-1} s_d / \sqrt{N}$. It captures how much the Cases differ from each other and thus requires at least two Cases.
- **Newcombe interval** over all Runs of each side pooled together. It captures the random variation from Run to Run. It stays wide when every Run passes or every Run fails.

$[L, U]$ spans both. A Verdict therefore never claims more than either one supports. For example, if every Canary passes every Run on both sides, the paired interval shrinks to a single point. The Newcombe interval then decides. With 12 such Canaries, $L = -0.096$ and the Verdict is `SUSTAINED`. With 8, $L = -0.138$ and the Verdict is `INCONCLUSIVE`.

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

1. After the first Wave, Ascendo checks each Role once. If `detectable` is 0.1 or less, the Role is done.
2. Otherwise, Ascendo splits the spread of the $d_i$ into $\sigma_b^2$ and $\sigma_w^2$. From these, it predicts the interval for a larger $K$. The second Wave brings each Case up to the smallest number of Runs that reaches the target. If no number of Runs reaches it, each Case goes up to `maxRuns`.
3. There is no third Wave. The Verdict uses every finished Run once. Deciding again after each Wave would make false Verdicts more likely.

Read `verdicts[].waves.reason` in the JSON report for each Role that reached a planning decision.

| Reason        | Meaning                                                                                                  |
| ------------- | -------------------------------------------------------------------------------------------------------- |
| `reached`     | The estimated detectable effect is 0.1 or smaller.                                                       |
| `fell-short`  | The second Wave ran its predicted Runs below `maxRuns`. The Verdict still fell just short of the target. |
| `max-runs`    | The Role hit `maxRuns`. More Runs would reach the target.                                                |
| `needs-cases` | Either the Role has fewer than two Cases or the differences between its Cases alone miss the target.     |

Use `waves.needed` to estimate the smallest number of Runs per Case that would reach the target. `max-runs` always includes it. `fell-short` includes it when such a number exists. This prediction uses the spread of completed Runs. Ascendo does not schedule those Runs automatically.

## Pinned Comparisons

The comparison with the Pin works the same way. The only difference is that the pinned Runs take the place of the Baseline Runs. Both Roles use one test with $\delta = 0.1$:

- `REGRESSED` when $U < -0.1$. A Plugin regression against the Pin gives exit code 2 unless a stop or a failure limit breach takes precedence.
- `IMPROVED` when $L > 0$.
- `SUSTAINED` when $L > -0.1$.
- `INCONCLUSIVE` otherwise.

At the regression threshold the nominal one-sided false alarm rate is 2.5% per Role. Shared Recordings and reused Runs can change that rate. Read the interval to see which drops the evidence rules out. Use `detectable` for planning.

## Reused Runs

Ascendo reuses the stored Plugin Runs of a Case only when at least 3 of them finished. If you edit a plugin file that none of them opened, Ascendo keeps them. They then say nothing about your edit. With 3 Runs, the worst-case bias from this reuse is 0.105 of the score. In that worst case, a true drop of about 0.2 can still show as `SUSTAINED`.

## Judge Votes

Let $n$ be the odd number of votes of a Judge. Let $e$ be the chance that a single vote is wrong. If votes err independently, the majority fails when more than half of them err:

$$
P(\text{majority wrong}) = \sum_{k = (n + 1) / 2}^{n} \binom{n}{k} e^k (1 - e)^{n - k}
$$

For $n = 3$ this is $3e^2 - 2e^3$. For $e = 0.1$ it is 0.028 with 3 votes and 0.0086 with 5 votes.

Additional votes reduce only random mistakes. Every ballot from one model on one rubric shares the same bias, which no number of extra votes removes.
