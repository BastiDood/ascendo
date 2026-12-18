# Scoring

This subsystem turns the Grader scores of the Runs into scores, Verdicts, and the plan of the Waves. It reads only completed Runs.

## Scores

- A Grader score is a number from 0 to 1. Presets and Judges return 0 or 1. A Judge returns 1 when more than half of its Votes are `PASS`. A tie therefore fails.
- The Run score is the weighted mean of the Grader scores.
- A Grader with `zeroOnFailure: true` sets the Run Score to 0 if it scores below 1. `maxFailureRate` alone leaves the weighted mean and pass unchanged. A zero-weight check can therefore flag a Case whose Runs all passed.
- A Grader passes in a Run when its score is at or above the threshold of 1. A Run passes when its score is at or above the threshold.
- A Run counts when its Session completed without errors. The summaries count only completed Runs. An errored Run is graded and reported. No summary counts it.
- The report gives the mean score, pass@k, and pass^k of each Grader, each Case, and each Role. pass^k measures reliability: the chance that $k$ Runs all pass.
- The report gives the Wilson interval of the pass rate of each Condition of each Case.
- The aggregates of a Role count only the Cases with at least one completed Run. A Case whose Sessions all error does not enter the mean as a 0 that no Run produced. It does not empty pass@k either. The report lists the left-out Cases in `excluded`. A summary without a completed Run has no `mean`.

## Verdicts

The report of either Mode gives one Verdict for each Role that has a Case. The Verdict compares the mean Run scores of the Conditions, not the pass rates. A Run score keeps partial credit. It carries more information than a pass. `weight` and `zeroOnFailure` decide how much each Grader counts.

For Case $i$ of a Role, let $\bar s^{\text{plugin}}_i$ and $\bar s^{\text{baseline}}_i$ be the mean scores of its completed Runs in each Condition. A Case without a completed Run in each Condition leaves the Verdict. The report lists it in `excluded`. The difference of Case $i$ is:

$$d_i = \bar s^{\text{plugin}}_i - \bar s^{\text{baseline}}_i$$

A Verdict describes the counted Cases of the Suite. Repeating Runs can reduce uncertainty about those Cases. It cannot reveal failures on starting points that the Suite omits. Cases with a common ancestor Turn can succeed or fail together. Their shared Recording limits precision.

The estimate of the Verdict is the mean $\bar d$ over the $N$ counted Cases. Each Case counts equally. The Verdict tests a null hypothesis about the true mean difference $\mu_d$:

| Role     | Test            | Null hypothesis $H_0$                                   | Verdict when the interval rejects $H_0$ |
| -------- | --------------- | ------------------------------------------------------- | --------------------------------------- |
| `target` | superiority     | $\mu_d \le 0$: the Plugin does not help                 | `IMPROVED`: $L > 0$                     |
| `canary` | non-inferiority | $\mu_d \le -\delta$: the Plugin costs at least $\delta$ | `SUSTAINED`: $L > -\delta$              |

$L$ and $U$ are the bounds of the 95% interval of $\mu_d$. The margin is $\delta = 0.1$. A test can never show that the Plugin has no effect. A Canary shows instead that the Plugin costs less than $\delta$.

A Role is `REGRESSED` when $U < -\delta$. Here $\delta = 0$ for a Target. A Role is `INCONCLUSIVE` when the interval decides neither way. `INCONCLUSIVE` means that the Suite cannot tell. It is no evidence that the Plugin has no effect.

The interval spans the following bounds and is clipped to $[-1, 1]$.

- The paired interval over the Cases measures the spread between the Cases. With $s_d$ as the standard deviation of the $d_i$, it is:

$$\bar d \pm t_{0.975,\,N-1} \cdot \frac{s_d}{\sqrt N}$$

- The Newcombe interval combines the Wilson intervals of the two Conditions. It treats the sum of the Run scores of each Condition across Cases as a count of fractional passes. A Run score lies in $[0, 1]$. Its variance is at most $\mu(1 - \mu)$ for mean $\mu$. This motivates the approximation. The bound alone gives no coverage guarantee for fractional scores. Unequal completion counts can also make the pooled difference differ from the equally weighted estimate.

- When two or more counted Cases share a first Turn, the [bound across starts](#shared-recordings) also contributes to the interval.

The paired interval collapses to a point when every $d_i$ is equal. This happens when every Canary passes every Run in both Conditions. The paired interval also needs at least two Cases. The Newcombe interval stays wide at 0% and 100%. The union keeps a Verdict from claiming more than either source supports. For example, 12 independent Canaries that pass every Run in both Conditions give $L = -0.096$ and `SUSTAINED`. 8 such Canaries give $L = -0.138$ and `INCONCLUSIVE`.

Every Verdict with an interval also gives `detectable`. It estimates the smallest distance from the null bound that a test of this width detects with 80% power. The null bound is $0$ for a Target and $-\delta$ for a Canary.

$$\text{detectable} = h \left(1 + \frac{z_{0.8}}{z_{0.975}}\right) \approx 1.43\,h$$

Here $h = \max(\bar d - L, U - \bar d)$ is the longer side of the union before the clip. The Newcombe interval is asymmetric near 0% and 100%. Compute the standard normal quantiles $z_p = \sqrt{2}\operatorname{erf}^{-1}(2p-1)$ at the exact decimal probabilities $p=0.975$ and $p=0.8$. Round each result once to the nearest binary64 value. Rounding the probabilities first can move a fractional Canary across its margin or change the Wave plan at the precision target. The normal approximation is a planning estimate. Actual power also depends on the distribution of scores and the sampling of the Runs. The paired interval alone treats Cases as independent. The bound across starts accounts for the uncertainty from shared Recordings. The normal approximation does not guarantee 80% power for that bound.

## Shared Recordings

Suppose several Cases continue one order lookup. A wrong order can affect every branch. Count each Case equally in the estimate. For uncertainty, group Cases by the first Turn of the Conversation. A standalone Case forms its own group. Group only the completed pairs of the current Role and comparison. For a Pin, use the matched Cases and take their pinned scores as the fixed reference.

When Cases share a first Turn, use a bound that allows arbitrary dependence within a start at a fixed Run count. One shared start gives $[-1,1]$ and an `INCONCLUSIVE` Verdict. For $G$ independent starts, let $S_g = \sum_{i\in g} d_i$ and let $M$ be the largest group size. Then $|S_g|\le M$ and $\sum_g E[S_g]=N\mu_d$. Using sums preserves the weight of each Case even when group sizes differ.

For any fixed $c\ge M$, the factors $1+S_g/c$ are nonnegative. Independence between starts and the arithmetic-geometric mean inequality give

$$E\left[\prod_g(1+S_g/c)\right] = \prod_g(1+E[S_g]/c) \le \left(1+\frac{N\mu_d}{Gc}\right)^G.$$

By Markov's inequality, the observed product exceeds this upper bound divided by $a$ with probability at most $a$. Solving for $\mu_d$ gives a lower bound. Negating the differences gives the upper bound.

$$B_c(S,a)=\frac{Gc}{N}\left[\left(a\prod_g(1+S_g/c)\right)^{1/G}-1\right],\qquad [B_c(S,a),-B_c(-S,a)].$$

Small scales favor consistent gains. At $c=M$, one complete loss in a largest group can make the product zero. Larger scales keep evidence from the other starts. Use $c_j=M2^j$ for $j=0,\ldots,\lceil\log_2(\sqrt G)\rceil$. This spans the largest possible group contribution through the scale of the sum of independent fluctuations. Intersect the bounds at these prespecified scales. Each tail spends $a_j=0.025/((j+1)(j+2))$. The sum telescopes to at most 0.025. The final Verdict interval spans this intersection, the paired interval, and the Newcombe interval. The extra bound can only widen it.

The fixed-sample bound needs independent starts and fixed group membership. It does not require equally distributed starts. With complete Runs and exchangeable Attempt vectors within each start, the same bound applies across both Waves. At each Run index, collect all Case differences for a start into one vector. Given the unordered sample of $k$ vectors, exchangeability makes the last vector uniform among them. Its removal leaves a mean whose conditional expectation equals the current mean. Across independent starts the conditional expectation of the product also stays fixed. The products therefore form a nonnegative reverse martingale. The reverse Ville inequality thus bounds the maximum product over the possible Run counts. This argument also applies to independent exchangeable streams of completed Runs with fixed, noninformative completion patterns and unchanged membership. It gives no guarantee for changing membership, informative errors, selection among edits, or dependence across starts. A selected Pin can also bias comparisons. Reusing a Recording supplies no new start.

Few starts can leave even a large observed gain inconclusive. For example, suppose a start yields a gain of 0.15 with probability $1/1.15$ and a loss of 1 otherwise. The expected gain is zero. Nine independent starts all gain 0.15 with probability $(1/1.15)^9$, well above 0.025. More Runs on those same starts cannot rule out that distribution.

## Flags

- `SATURATED`: a Target whose Baseline mean score is at least 0.9. The Baseline Condition already passes it. The Plugin has no room to show a gain there. Its $d_i$ near 0 dilutes the gain of the other Targets.
- `MISSED`: an expected Trigger did not fire in every completed Run of the Plugin Condition.

## Power

For independent Cases, the variance of a mean over $N$ Cases with $K$ Runs each is $(\sigma^2_{\text{between}} + \sigma^2_{\text{within}} / K) / N$. More Runs shrink only the second term. More Cases shrink both. A Suite therefore gains more power from distinct Cases than from Runs.

## Waves

`full` runs each Role in at most two Waves. `lite` runs only the First Wave. The Roles of a Harness run their Waves side by side on the shared scheduler.

1. The First Wave plans 3 Runs per Case, the usual trial count of skill benchmarks such as [SkillsBench](https://arxiv.org/abs/2602.12670). Three Runs estimate the Run noise of a Case well enough to size the Second Wave.
2. The planner then reads the completed Runs of the Role once. A new plan stops if fewer than two Cases count, if the shared starts rule out the target, or if `detectable` against the Baseline Condition is at most $\delta = 0.1$.
3. Otherwise the planner predicts the union interval at more Runs per Case. The Second Wave goes to the fewest Runs whose prediction meets the target, or else to `maxRuns`.
4. After the Second Wave, the Verdict reads every completed Run. No further Wave follows.

The Store keeps the planned Runs of a Role. The key covers the Role, the marks of the Generations of its First Wave, the Runs of that Wave, and `maxRuns`. `lite` caps `maxRuns` at the First Wave. An Invocation that reuses these Sessions thus plans the same Runs, also after an edit of a Grader. Two Invocations that plan one key at once both plan the Runs of the first. `--refresh` starts new Generations with new marks. It thus plans again. A stopped Harness stores no plan. The reason that the Waves stopped is not stored. It follows from the current scores.

This is a two-stage design with an internal pilot: the First Wave sizes the Run count, and the Second Wave completes it. The planner decides only once. Deciding again after every Wave would let the stop follow the estimate. That inflates the false Verdicts. In the simulation, a Canary at the margin got a false `SUSTAINED` in 2.7% of Invocations when the planner decided again after each Wave. It got one in 2.1% with two stages.

The prediction splits the variance of the $d_i$ into the spread between the Cases and the noise of the Runs. This is the method-of-moments estimate of a one-way random-effects model:

- $v^{\text{plugin}}$ and $v^{\text{baseline}}$ are the variance of one Run score in each Condition: the mean sample variance over the Cases with at least two completed Runs in that Condition. Without such a Case, it is the bound $\mu(1 - \mu)$ of the pooled mean $\mu$. This bound only sizes the Waves. The Verdict never uses it.
- $n_i$ is the number of completed Runs of Case $i$ in a Condition. With equal Run counts, the sum below is the mean noise of the Cases. With errored Runs, each Case adds the noise of its own Runs.

$$\hat\sigma^2_{\text{between}} = \max\left(0,\ s_d^2 - \frac{1}{N} \sum_i \left(\frac{v^{\text{plugin}}}{n^{\text{plugin}}_i} + \frac{v^{\text{baseline}}}{n^{\text{baseline}}_i}\right)\right)$$

At $K$ Runs per Case, the paired part has the variance $\hat\sigma^2_{\text{between}} + (v^{\text{plugin}} + v^{\text{baseline}}) / K$. The Newcombe part keeps the pooled rate of each Condition over $N \cdot K$ Runs. The prediction combines both parts with the same union and `detectable` as the Verdict.

When Cases share a first Turn, their group sizes alone can rule out the precision target. For $\bar d\ge 0$, apply the arithmetic-geometric mean inequality to the observed factors at each scale. The distance to the lower bound satisfies

$$\bar d - B_{c_j}(S,a_j) \ge \left(\frac{Gc_j}{N}+\bar d\right)(1-a_j^{1/G}) \ge \frac{GM}{N}(1-0.0125^{1/G}).$$

For $\bar d<0$, apply the same argument to the upper bound. Clipping that side to the score range leaves a distance of at least 1 if the clip applies. Thus the longer side has a lower bound even if all Run noise disappears.

$$h \ge \min\left(1,\frac{GM}{N}(1-0.0125^{1/G})\right)$$

For planning, replace $N$ in the denominator with the number of selected Cases in the Role. An excluded Case can still complete a pair in the Second Wave. Recovery cannot decrease $M$ or $G(1-0.0125^{1/G})$. If this lower bound times the detectable effect factor exceeds the target, stop after the First Wave.

Otherwise, the planner holds the observed bound across starts fixed in every prediction. If every prediction misses the target, the Role goes to `maxRuns`. The First Wave can overestimate the observed spread. Recompute the interval from all completed pairs after the last Wave. A plan stored for the same Generations still takes precedence.

The Waves of a Role stop for one of four reasons:

| Reason        | Meaning                                                                                                     |
| ------------- | ----------------------------------------------------------------------------------------------------------- |
| `reached`     | The estimated detectable effect is at most the target.                                                      |
| `fell-short`  | The Second Wave ran the predicted Runs below `maxRuns`. The Verdict fell just short of the target.          |
| `max-runs`    | The Role reached `maxRuns`. More Runs would meet the target.                                                |
| `needs-cases` | Too few Cases count, shared starts rule out the target, or the Role hit `maxRuns` with no viable Run count. |

A Role that misses the target also names `needed` when the interval with endless Runs reaches the target: the fewest Runs per Case whose prediction reaches it, computed with the spread of every completed Run. `max-runs` always names it. Without it, the Waves of a Role at `maxRuns` stop with `needs-cases`. `needed` only informs the reader. No Wave runs it.

The stop reads only the width of the interval, never the Verdict. The Runs of a Role count planned Attempts, errored ones included. The Second Wave never runs an errored Attempt again. It starts at the next Attempt number.

`pnpm --filter @ascendo/core simulate` runs the Waves and Verdicts of core on synthetic Suites at zero Run cost. `--replications` sets the number of Suites per scenario with random outcomes. A scenario with fixed outcomes runs once. The samples use a fixed seed. Calibration checks report the 95% interval of each false-Verdict rate. The command exits with 1 when the whole interval of a calibration rate lies above 2.5%.

Calibration checks include shared first Turns, unequal group sizes, independent Run errors, branches below a shared first Turn, asymmetric gains with zero mean, and catastrophic Canary losses. They run the same planner and Verdict as a Suite. Diagnostics with real gains measure the cost in detection power. Other scenarios cover fractional scores, Pins, sparse regressions, rare Triggers, reuse, and selection among edits.

## Sources

- [A Unified Recipe for Deriving (Time-Uniform) PAC-Bayes Bounds](https://www.jmlr.org/papers/v24/23-0401.html) (Chugg, Wang, and Ramdas, 2023), Lemma 2 on the reverse Ville inequality.
- [Adding Error Bars to Evals](https://arxiv.org/abs/2411.00640) (Miller, 2024): paired differences over the Cases, their standard error, and the power analysis.
- [Probable Inference, the Law of Succession, and Statistical Inference](https://doi.org/10.1080/01621459.1927.10502953) (Wilson, 1927): the Wilson interval.
- [Interval Estimation for the Difference Between Independent Proportions](<https://doi.org/10.1002/(SICI)1097-0258(19980430)17:8%3C873::AID-SIM779%3E3.0.CO;2-I>) (Newcombe, 1998): the Newcombe interval of a difference of rates.
- [A Better Bound on the Variance](https://doi.org/10.1080/00029890.2000.12005203) (Bhatia and Davis, 2000): the variance bound for fractional scores.
- [Non-Inferiority Clinical Trials](https://www.fda.gov/regulatory-information/search-fda-guidance-documents/non-inferiority-clinical-trials) (FDA): the non-inferiority margin.
- [Counterfactual Trace Auditing of LLM Agent Skills](https://arxiv.org/abs/2605.11946): the ceiling of the Baseline pass rate. Above it, a task shows no gain.
