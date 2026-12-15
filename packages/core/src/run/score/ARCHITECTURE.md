# Scoring

This subsystem turns the Grader scores of the Runs into scores, Verdicts, and the plan of the Waves. It reads only completed Runs.

## Scores

- A Grader score is a number from 0 to 1. Presets and Judges return 0 or 1. A Judge returns 1 when more than half of its Votes are `PASS`. A tie therefore fails.
- The Run score is the weighted mean of the Grader scores.
- A Grader with `zeroOnFailure: true` sets the Run Score to 0 if it scores below 1. `propagateOnFailure` alone leaves the weighted mean and pass unchanged. A zero-weight check can therefore flag a Case whose Runs all passed.
- A Grader passes in a Run when its score is at or above the threshold of 1. A Run passes when its score is at or above the threshold.
- A Run counts when its Session completed without errors. The summaries count only completed Runs. An errored Run is graded and reported. No summary counts it.
- The report gives the mean score, pass@k, and pass^k of each Grader, each Case, and each Role. pass^k measures reliability: the chance that $k$ Runs all pass.
- The report gives the Wilson interval of the pass rate of each Condition of each Case.
- The aggregates of a Role count only the Cases with at least one completed Run. A Case whose Sessions all error does not enter the mean as a 0 that no Run produced. It does not empty pass@k either. The report lists the left-out Cases in `excluded`. A summary without a completed Run has no `mean`.

## Verdicts

The report of either Mode gives one Verdict for each Role that has a Case. The Verdict compares the mean Run scores of the Conditions, not the pass rates. A Run score keeps partial credit. It carries more information than a pass. `weight` and `zeroOnFailure` decide how much each Grader counts.

For Case $i$ of a Role, let $\bar s^{\text{plugin}}_i$ and $\bar s^{\text{baseline}}_i$ be the mean scores of its completed Runs in each Condition. A Case without a completed Run in each Condition leaves the Verdict. The report lists it in `excluded`. The difference of Case $i$ is:

$$d_i = \bar s^{\text{plugin}}_i - \bar s^{\text{baseline}}_i$$

A Verdict describes the counted Cases of the Suite. Repeating Runs can reduce uncertainty about those Cases. It cannot reveal failures on starting points that the Suite omits. Recording counts describe shared history. They change neither the interval nor the Verdict.

The estimate of the Verdict is the mean $\bar d$ over the $N$ counted Cases. Each Case counts equally. The Verdict tests a null hypothesis about the true mean difference $\mu_d$:

| Role     | Test            | Null hypothesis $H_0$                                   | Verdict when the interval rejects $H_0$ |
| -------- | --------------- | ------------------------------------------------------- | --------------------------------------- |
| `target` | superiority     | $\mu_d \le 0$: the Plugin does not help                 | `IMPROVED`: $L > 0$                     |
| `canary` | non-inferiority | $\mu_d \le -\delta$: the Plugin costs at least $\delta$ | `SUSTAINED`: $L > -\delta$              |

$L$ and $U$ are the bounds of the 95% interval of $\mu_d$. The margin is $\delta = 0.1$. A test can never show that the Plugin has no effect. A Canary shows instead that the Plugin costs less than $\delta$.

A Role is `REGRESSED` when $U < -\delta$. Here $\delta = 0$ for a Target. A Role is `INCONCLUSIVE` when the interval decides neither way. `INCONCLUSIVE` means that the Suite cannot tell. It is no evidence that the Plugin has no effect.

The interval is the union of two 95% intervals clipped to $[-1, 1]$:

- The paired interval over the Cases measures the spread between the Cases. With $s_d$ as the standard deviation of the $d_i$, it is:

$$\bar d \pm t_{0.975,\,N-1} \cdot \frac{s_d}{\sqrt N}$$

- The Newcombe interval combines the Wilson intervals of the two Conditions. It treats the sum of the Run scores of each Condition across Cases as a count of fractional passes. A Run score lies in $[0, 1]$. Its variance is at most $\mu(1 - \mu)$ for mean $\mu$. This motivates the approximation. The bound alone gives no coverage guarantee for fractional scores. Unequal completion counts can also make the pooled difference differ from the equally weighted estimate.

The paired interval collapses to a point when every $d_i$ is equal. This happens when every Canary passes every Run in both Conditions. The paired interval also needs at least two Cases. The Newcombe interval stays wide at 0% and 100%. The union keeps a Verdict from claiming more than either source supports. For example, 12 Canaries that pass every Run in both Conditions give $L = -0.096$ and `SUSTAINED`. 8 such Canaries give $L = -0.138$ and `INCONCLUSIVE`.

Every Verdict with an interval also gives `detectable`. It estimates the smallest distance from the null bound that a test of this width detects with 80% power. The null bound is $0$ for a Target and $-\delta$ for a Canary.

$$\text{detectable} = h \left(1 + \frac{z_{0.8}}{z_{0.975}}\right) \approx 1.43\,h$$

Here $h = \max(\bar d - L, U - \bar d)$ is the longer side of the union before the clip. The Newcombe interval is asymmetric near 0% and 100%. The normal approximation is a planning estimate. Actual power also depends on the distribution of scores and the sampling of the Runs. The paired interval treats Cases as independent. Several Cases that share a Recording can overstate the evidence for a gain across Conversations.

## Flags

- `SATURATED`: a Target whose Baseline mean score is at least 0.9. The Baseline Condition already passes it. The Plugin has no room to show a gain there. Its $d_i$ near 0 dilutes the gain of the other Targets.
- `MISSED`: an expected Trigger did not fire in every completed Run of the Plugin Condition.

## Power

The variance of a mean over $N$ Cases with $K$ Runs each is $(\sigma^2_{\text{between}} + \sigma^2_{\text{within}} / K) / N$. More Runs shrink only the second term. More Cases shrink both. A Suite therefore gains more power from distinct Cases than from Runs.

## Waves

`full` runs each Role in at most two Waves. `lite` runs only the First Wave. The Roles of a Harness run their Waves side by side on the shared scheduler.

1. The First Wave plans 3 Runs per Case, the usual trial count of skill benchmarks such as [SkillsBench](https://arxiv.org/abs/2602.12670). Three Runs estimate the Run noise of a Case well enough to size the Second Wave.
2. The planner then reads the completed Runs of the Role once. The Role stops when `detectable` against the Baseline Condition is at most $\delta = 0.1$.
3. Otherwise the planner predicts the union interval at more Runs per Case. The Second Wave goes to the fewest Runs whose prediction meets the target, or else to `maxRuns`.
4. After the Second Wave, the Verdict reads every completed Run. No further Wave follows.

The Store keeps the planned Runs of a Role. The key covers the Role, the marks of the Generations of its First Wave, the Runs of that Wave, and `maxRuns`. `lite` caps `maxRuns` at the First Wave. An Invocation that reuses these Sessions thus plans the same Runs, also after an edit of a Grader. Two Invocations that plan one key at once both plan the Runs of the first. `--refresh` starts new Generations with new marks. It thus plans again. A stopped Harness stores no plan. The reason that the Waves stopped is not stored. It follows from the current scores.

This is a two-stage design with an internal pilot: the First Wave sizes the Run count, and the Second Wave completes it. The planner decides only once. Deciding again after every Wave would let the stop follow the estimate. That inflates the false Verdicts. In the simulation, a Canary at the margin got a false `SUSTAINED` in 2.7% of Invocations when the planner decided again after each Wave. It got one in 2.1% with two stages.

The prediction splits the variance of the $d_i$ into the spread between the Cases and the noise of the Runs. This is the method-of-moments estimate of a one-way random-effects model:

- $v^{\text{plugin}}$ and $v^{\text{baseline}}$ are the variance of one Run score in each Condition: the mean sample variance over the Cases with at least two completed Runs in that Condition. Without such a Case, it is the bound $\mu(1 - \mu)$ of the pooled mean $\mu$. This bound only sizes the Waves. The Verdict never uses it.
- $n_i$ is the number of completed Runs of Case $i$ in a Condition. With equal Run counts, the sum below is the mean noise of the Cases. With errored Runs, each Case adds the noise of its own Runs.

$$\hat\sigma^2_{\text{between}} = \max\left(0,\ s_d^2 - \frac{1}{N} \sum_i \left(\frac{v^{\text{plugin}}}{n^{\text{plugin}}_i} + \frac{v^{\text{baseline}}}{n^{\text{baseline}}_i}\right)\right)$$

At $K$ Runs per Case, the paired part has the variance $\hat\sigma^2_{\text{between}} + (v^{\text{plugin}} + v^{\text{baseline}}) / K$. The Newcombe part keeps the pooled rate of each Condition over $N \cdot K$ Runs. The prediction combines both parts with the same union and `detectable` as the Verdict.

A First Wave estimates the spread between the Cases too roughly to give up on more Runs. A Role whose prediction misses the target at every Run count therefore runs its Second Wave to `maxRuns`. Each Run only narrows the interval.

The Waves of a Role stop for one of four reasons:

| Reason        | Meaning                                                                                                          |
| ------------- | ---------------------------------------------------------------------------------------------------------------- |
| `reached`     | The estimated detectable effect is at most the target.                                                           |
| `fell-short`  | The Second Wave ran the predicted Runs below `maxRuns`. The Verdict fell just short of the target.               |
| `max-runs`    | The Role reached `maxRuns`. More Runs would meet the target.                                                     |
| `needs-cases` | The Role has fewer than two counted Cases, or at `maxRuns` the spread between its Cases alone misses the target. |

A Role that misses the target also names `needed` when the interval with endless Runs reaches the target: the fewest Runs per Case whose prediction reaches it, computed with the spread of every completed Run. `max-runs` always names it. Without it, the Waves of a Role at `maxRuns` stop with `needs-cases`. `needed` only informs the reader. No Wave runs it.

The stop reads only the width of the interval, never the Verdict. The Runs of a Role count planned Attempts, errored ones included. The Second Wave never runs an errored Attempt again. It starts at the next Attempt number.

`pnpm --filter @ascendo/core simulate` runs the Waves and Verdicts of core on synthetic Suites at zero Run cost. `--replications` sets the number of Suites per scenario with random outcomes. A scenario with fixed outcomes runs once. The samples use a fixed seed. Calibration checks report the 95% interval of each false-Verdict rate. The command exits with 1 when the whole interval of a calibration rate lies above 2.5%.

The scenarios cover fractional Grader scores, Graders with `zeroOnFailure`, errored Runs, and comparisons against a Pin with a different number of Runs. Diagnostics show how sparse regressions, rare Triggers, Store reuse across successive skill body edits, shared Recordings, and selection among edits affect Verdicts. The Store comparison uses the same Pin for reuse and fresh Plugin Runs. It reports the simulated cost as new Runs. The shared Recording scenario also groups the same Runs by Recording for a second estimate of uncertainty. Only the simulator groups Cases this way. Only calibration results determine the exit code.

The Recording diagnostics compare a Role Verdict with a grouped interval on the same Runs. Each Case keeps its weight. The Newcombe interval and Waves stay fixed. The simulator groups the centered Case differences by first Turn. For $G$ groups of $N$ Cases in total, let $u_g$ be the sum of differences from the overall mean in group $g$. The squared standard error is $G \sum_g u_g^2 / ((G-1)N^2)$. The paired interval uses $G-1$ degrees of freedom. One group gives no estimate of variation across Recordings. The diagnostics also test unequal group sizes, unequal completion counts, and grouping by immediate Turn when branches share a first Turn. One large group can still inflate false gains. Coverage diagnostics hold 18 Cases and nine roots fixed. The largest root has either two or ten Cases. They compare asymmetric Target effects that cancel in expectation, complete Canary failures on 15% of starts, and independent Target Runs despite shared history.

## Sources

- [Adding Error Bars to Evals](https://arxiv.org/abs/2411.00640) (Miller, 2024): paired differences over the Cases, their standard error, and the power analysis.
- [Probable Inference, the Law of Succession, and Statistical Inference](https://doi.org/10.1080/01621459.1927.10502953) (Wilson, 1927): the Wilson interval.
- [Interval Estimation for the Difference Between Independent Proportions](<https://doi.org/10.1002/(SICI)1097-0258(19980430)17:8%3C873::AID-SIM779%3E3.0.CO;2-I>) (Newcombe, 1998): the Newcombe interval of a difference of rates.
- [A Better Bound on the Variance](https://doi.org/10.1080/00029890.2000.12005203) (Bhatia and Davis, 2000): the variance bound for fractional scores.
- [Non-Inferiority Clinical Trials](https://www.fda.gov/regulatory-information/search-fda-guidance-documents/non-inferiority-clinical-trials) (FDA): the non-inferiority margin.
- [Counterfactual Trace Auditing of LLM Agent Skills](https://arxiv.org/abs/2605.11946): the ceiling of the Baseline pass rate. Above it, a task shows no gain.
