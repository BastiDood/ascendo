# Scoring

This subsystem turns the Grader scores of the Runs into scores, Verdicts, and the plan of the Waves. It reads only Counted Runs.

## Scores

- A Grader score is a number from 0 to 1. An Assertion scores one for Pass and zero for Fail or Unavailable. An available Metric keeps its value. An Unavailable Metric scores zero. The summary counts Unavailable results separately. A Judge returns 1 when more than half of its Votes are `PASS`. A tie therefore fails.
- The Run score is the weighted mean of the Grader scores.
- A Grader with `zeroOnFailure: true` sets the Run Score to 0 if it scores below 1. Enforcement alone leaves the weighted mean and pass unchanged. A zero-weight check can therefore flag a Case whose Runs all passed.
- A Grader passes in a Run when its score is at or above the threshold of 1. A Run passes when its score is at or above the threshold.
- A Run counts when each of its Sessions completed without errors. An errored Run is reported. No summary counts it.
- A Blocked Run counts with a score of 0 from every Grader of its Case. No Grader of the Case saw a reply. Each Assertion and Metric is Unavailable. A requirement on such a Grader can therefore stay Unresolved. A Blocked Plugin Run itself already fails the command.
- The report gives the mean score, pass@k, and pass^k of each Grader, each Case, and each Role. pass^k measures reliability: the chance that $k$ Runs all pass.
- The report gives the Wilson interval of the pass rate of each Condition of each Case.
- The aggregates of a Role count only the Cases with at least one Counted Run. A Case whose Sessions all error does not enter the mean as a 0 that no Run produced. It does not empty pass@k either. The report lists the left-out Cases in `excluded`. A summary without a Counted Run has no `mean`.

## Verdicts

The report of either Mode gives one Verdict for each Role that has a Case. It gives none when a stop comes before any Run. The Verdict compares the mean Run scores of the Conditions, not the pass rates. A Run score keeps partial credit. It carries more information than a pass. `weight` and `zeroOnFailure` decide how much each Grader counts.

For Case $i$ of a Role, let $\bar s^{\text{plugin}}_i$ and $\bar s^{\text{baseline}}_i$ be the mean scores of its Counted Runs in each Condition. A Case without a Counted Run in each Condition leaves the Verdict. The report lists it in `excluded`. The difference of Case $i$ is:

$$d_i = \bar s^{\text{plugin}}_i - \bar s^{\text{baseline}}_i$$

A Verdict describes the counted Cases of the Suite. Repeating Runs can reduce uncertainty about those Cases. It cannot reveal failures on starting points that the Suite omits.

The estimate of the Verdict is the mean $\bar d$ over the $N$ counted Cases. Each Case counts equally. The Verdict tests a null hypothesis about the true mean difference $\mu_d$:

| Role     | Test            | Null hypothesis $H_0$                                   | Verdict when the interval rejects $H_0$ |
| -------- | --------------- | ------------------------------------------------------- | --------------------------------------- |
| `target` | superiority     | $\mu_d \le 0$: the Plugin does not help                 | `IMPROVED`: $L > 0$                     |
| `canary` | non-inferiority | $\mu_d \le -\delta$: the Plugin costs at least $\delta$ | `SUSTAINED`: $L > -\delta$              |

$L$ and $U$ are the bounds of the 95% interval of $\mu_d$. The margin is $\delta = 0.1$. A test can never show that the Plugin has no effect. A Canary shows instead that the Plugin costs less than $\delta$.

A Role is `REGRESSED` when $U < -\delta$. Here $\delta = 0$ for a Target. A Role is `INCONCLUSIVE` when the interval decides neither way. `INCONCLUSIVE` means that the Suite cannot tell. It is no evidence that the Plugin has no effect.

The Verdict spans the paired interval and the Newcombe interval. Clip the result to $[-1, 1]$. With one Case only Newcombe applies.

- The paired interval measures the spread between the Cases. With $s_d$ as the standard deviation of the $d_i$, it is:

$$\bar d \pm t_{0.975,\,N-1} \cdot \frac{s_d}{\sqrt N}$$

- The Newcombe interval combines the Wilson intervals of the two Conditions. It treats the sum of the Run scores of each Condition across Cases as a count of fractional passes. A Run score lies in $[0, 1]$. Its variance is at most $\mu(1 - \mu)$ for mean $\mu$. This motivates the approximation. The bound alone gives no coverage guarantee for fractional scores. Unequal completion counts can also make the pooled difference differ from the equally weighted estimate.

The paired interval collapses to a point when every $d_i$ is equal. This happens when every Canary passes every Run in both Conditions. The paired interval also needs at least two Cases. The Newcombe interval stays wide at 0% and 100%. The union keeps a Verdict from claiming more than either source supports. After the First Wave of three Runs per Condition, 12 independent Canaries that pass every Run give $L = -0.096$ and `SUSTAINED`. 8 such Canaries give $L = -0.138$ and `INCONCLUSIVE`.

Every Verdict with an interval also gives `detectable`. It estimates the smallest distance from the null bound that a test of this width detects with 80% power. The null bound is $0$ for a Target and $-\delta$ for a Canary.

$$\text{detectable} = h \left(1 + \frac{z_{0.8}}{z_{0.975}}\right) \approx 1.43\,h$$

Here $h = \max(\bar d - L, U - \bar d)$ is the longer side of the union before the clip. The Newcombe interval is asymmetric near 0% and 100%. Compute the standard normal quantiles $z_p = \sqrt{2}\operatorname{erf}^{-1}(2p-1)$ at the exact decimal probabilities $p=0.975$ and $p=0.8$. Round each result once to the nearest binary64 value. Rounding the probabilities first can move a fractional Canary across its margin or change the Wave plan at the precision target. The normal approximation is a planning estimate. Actual power also depends on the distribution of scores and the sampling of the Runs.

## Assumptions

The unit of weighting is the Case. The mix of Cases determines the question. Six Cases that follow one opening contribute six times as much to the estimate as one standalone Case. Generalization beyond that mix requires a representative Suite. Fix the Cases before judging the results. The Verdict makes no claim about how often users choose each path.

The unit of independence is the Attempt. Every Attempt sends its Conversation from the first message. Two Cases with a common beginning thus each sample their own reply to it. A Plugin that handles this beginning badly lowers both of them. This is a property of the Suite and no chance event of one Session. The author decides how often the Suite asks the same question.

The confidence level concerns one comparison. It assumes fixed selection of the Plugin, Cases, and Graders. It does not cover selection across edits, Roles, Harnesses, or Pins. A reused Attempt supplies no new evidence.

## Flags

`SATURATED` marks a Target whose Baseline mean score is at least 0.9. The Baseline Condition already passes it. The Plugin has no room to show a gain there. Its $d_i$ near 0 dilutes the gain of the other Targets.

## Power

For independent Cases, the variance of a mean over $N$ Cases with $K$ Runs each is $(\sigma^2_{\text{between}} + \sigma^2_{\text{within}} / K) / N$. More Runs shrink only the second term. More Cases shrink both. A Suite therefore gains more power from distinct Cases than from Runs.

## Waves

`full` runs each Role in at most two Waves. `lite` runs only the First Wave. The Roles of a Harness run their Waves side by side on the shared scheduler.

1. The First Wave plans 3 Runs per Case, the usual trial count of skill benchmarks such as [SkillsBench](https://arxiv.org/abs/2602.12670). Three Runs estimate the Run noise of a Case well enough to size the Second Wave.
2. The planner then reads the Counted Runs of the Role once. A new plan stops if fewer than two Cases count or if the interval against the Baseline Condition gives a detectable effect of at most 0.1.
3. Otherwise, the planner predicts the union interval at more Runs per Case. The Second Wave goes to the fewest Runs whose prediction meets the target, or else to `maxRuns`.
4. After the Second Wave, the Verdict reads every Counted Run. No further Wave follows.

No plan is stored. A Role never counts fewer Runs than every one of its Chains already holds, up to `maxRuns`. `lite` caps `maxRuns` at the First Wave. An edit of a Grader thus cannot drop Runs that an earlier Invocation paid for. The reason that the Waves stopped follows from the current scores.

The First Wave serves as an internal pilot. Its Counted Runs count toward the Verdict. The planner decides only once. Deciding again after every Wave would let the stop follow the estimate. That inflates the false Verdicts.

Fast iteration on a Plugin rules out a separate pilot for choosing an inference method. An independent pilot would spend Sessions that cannot count toward the final comparison. The User would also wait for that choice before collecting fresh evidence. The First Wave can size the Second Wave. It cannot license a switch to whichever interval looks most favorable.

Simultaneous bounds for several candidate methods would require no extra pilot. They would have to share the error budget or justify joint coverage another way. Wider intervals can require more Runs or distinct Cases. Ascendo fixes the Verdict rule before seeing scores.

The prediction splits the variance of the $d_i$ into the spread between the Cases and the noise of the Runs. This is the method-of-moments estimate of a one-way random-effects model:

- $v^{\text{plugin}}$ and $v^{\text{baseline}}$ are the variance of one Run score in each Condition: the mean sample variance over the Cases with at least two Counted Runs in that Condition. Without such a Case, it is the bound $\mu(1 - \mu)$ of the pooled mean $\mu$. This bound only sizes the Waves. The Verdict never uses it.
- $n_i$ is the number of Counted Runs of Case $i$ in a Condition. With equal Run counts, the sum below is the mean noise of the Cases. With errored Runs, each Case adds the noise of its own Runs.

$$\hat\sigma^2_{\text{between}} = \max\left(0,\ s_d^2 - \frac{1}{N} \sum_i \left(\frac{v^{\text{plugin}}}{n^{\text{plugin}}_i} + \frac{v^{\text{baseline}}}{n^{\text{baseline}}_i}\right)\right)$$

At $K$ Runs per Case, the paired part has the variance $\hat\sigma^2_{\text{between}} + (v^{\text{plugin}} + v^{\text{baseline}}) / K$. The Newcombe part keeps the pooled rate of each Condition over $N \cdot K$ Runs. The predicted interval spans both parts. The planner applies the same detectable effect formula to it at each Run count.

If every prediction misses the target, the Role goes to `maxRuns`. The First Wave can overestimate the observed spread. Recompute the interval from all counted pairs after the last Wave.

The Waves of a Role stop for one of four reasons:

| Reason        | Meaning                                                                     |
| ------------- | --------------------------------------------------------------------------- |
| `reached`     | The detectable effect is at most the target.                                |
| `fell-short`  | The plan ended below `maxRuns`. The final interval still misses the target. |
| `max-runs`    | The Role reached `maxRuns`. More Runs would meet the target.                |
| `needs-cases` | Too few Cases count or the Role hit `maxRuns` with no viable Run count.     |

A Role that misses the target also names `needed` when the interval with endless Runs reaches the target: the fewest Runs per Case whose prediction reaches it, computed with the spread of every Counted Run. `max-runs` always names it. Without it, the Waves of a Role at `maxRuns` stop with `needs-cases`. `needed` only informs the reader. No Wave runs it.

The stop reads only the width of the interval, never the Verdict. The Runs of a Role count planned Attempts, errored ones included. The Second Wave never runs an errored Attempt again. It starts at the next Attempt number.

`pnpm --filter @ascendo/runner simulate:calibration` runs the Waves and Verdicts of the Runner on synthetic Suites at zero Run cost. `--replications` sets the number of Suites per scenario with random outcomes. A scenario with fixed outcomes runs once. The samples use a fixed seed. Calibration checks report the 95% interval of each false-Verdict rate. The command exits with 1 when the whole interval of a calibration rate lies above 2.5%.

Calibration checks cover independent Run errors, Blocked Runs, fractional scores, Pins, and Canary losses at the margin. They run the same planner and Verdict as a Suite. Diagnostics with real gains measure the detection power. Other scenarios cover sparse regressions, rare Triggers, reuse, and selection among edits.

One diagnostic shows why no two Attempts share a reply. The Plugin fails the first message of 12 Canaries with probability 0.1. This is a loss at the margin. When each Attempt sends every message itself, about 1.4% of the synthetic Suites read `SUSTAINED`. When all Runs of a Condition continue one stored reply, 28% do.

## Sources

- [Adding Error Bars to Evals](https://arxiv.org/abs/2411.00640) (Miller, 2024): paired differences over the Cases, their standard error, and the power analysis.
- [Probable Inference, the Law of Succession, and Statistical Inference](https://doi.org/10.1080/01621459.1927.10502953) (Wilson, 1927): the Wilson interval.
- [Interval Estimation for the Difference Between Independent Proportions](<https://doi.org/10.1002/(SICI)1097-0258(19980430)17:8%3C873::AID-SIM779%3E3.0.CO;2-I>) (Newcombe, 1998): the Newcombe interval of a difference of rates.
- [A Better Bound on the Variance](https://doi.org/10.1080/00029890.2000.12005203) (Bhatia and Davis, 2000): the variance bound for fractional scores.
- [Non-Inferiority Clinical Trials](https://www.fda.gov/regulatory-information/search-fda-guidance-documents/non-inferiority-clinical-trials) (FDA): the non-inferiority margin.
- [Counterfactual Trace Auditing of LLM Agent Skills](https://arxiv.org/abs/2605.11946): the ceiling of the Baseline pass rate. Above it, a task shows no gain.
