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

The Verdict spans Newcombe and one bound determined by the counted Cases of this comparison. Clip the result to $[-1, 1]$. With one Case only Newcombe applies.

- When each Case has its own start, the paired interval measures the spread between the Cases. With $s_d$ as the standard deviation of the $d_i$, it is:

$$\bar d \pm t_{0.975,\,N-1} \cdot \frac{s_d}{\sqrt N}$$

- The Newcombe interval combines the Wilson intervals of the two Conditions. It treats the sum of the Run scores of each Condition across Cases as a count of fractional passes. A Run score lies in $[0, 1]$. Its variance is at most $\mu(1 - \mu)$ for mean $\mu$. This motivates the approximation. The bound alone gives no coverage guarantee for fractional scores. Unequal completion counts can also make the pooled difference differ from the equally weighted estimate.

- When two or more counted Cases share a first Turn, the [bound across starts](#shared-recordings) replaces the paired interval for the entire comparison. Siblings can move together or in opposite directions. Their total contribution to the mean determines the evidence from that start. The paired interval assumes independent Cases.

The paired interval collapses to a point when every $d_i$ is equal. This happens when every Canary passes every Run in both Conditions. The paired interval also needs at least two Cases. The Newcombe interval stays wide at 0% and 100%. The union keeps a Verdict from claiming more than either source supports. After the First Wave of three Runs per Condition, 12 independent Canaries that pass every Run give $L = -0.096$ and `SUSTAINED`. 8 such Canaries give $L = -0.138$ and `INCONCLUSIVE`.

Every Verdict with an interval also gives `detectable`. It estimates the smallest distance from the null bound that a test of this width detects with 80% power. The null bound is $0$ for a Target and $-\delta$ for a Canary.

$$\text{detectable} = h \left(1 + \frac{z_{0.8}}{z_{0.975}}\right) \approx 1.43\,h$$

Here $h = \max(\bar d - L, U - \bar d)$ is the longer side of the union before the clip. The Newcombe interval is asymmetric near 0% and 100%. Compute the standard normal quantiles $z_p = \sqrt{2}\operatorname{erf}^{-1}(2p-1)$ at the exact decimal probabilities $p=0.975$ and $p=0.8$. Round each result once to the nearest binary64 value. Rounding the probabilities first can move a fractional Canary across its margin or change the Wave plan at the precision target. The normal approximation is a planning estimate. Actual power also depends on the distribution of scores and the sampling of the Runs. The paired interval alone treats Cases as independent. The bound across starts accounts for the uncertainty from shared Recordings. The normal approximation does not guarantee 80% power for that bound.

## Assumptions

The unit of weighting is the Case. The unit of independence for shared Recordings is the start. The mix of Cases determines the question. A start with six counted branches contributes six times as much to the estimate as one standalone Case. Generalization beyond that mix requires a representative Suite. Fix the Cases and their ancestry before judging the results. Even a complete set of menu choices does not sample another opening. The Verdict makes no claim about how often users choose each path.

A common ancestor Turn expresses dependence. Follow every `after` link to the first Turn regardless of depth. Distinct first Turns count separately even in the same Conversation. A Group, a shared World, and similar prompts imply no grouping for inference. A setup Turn introduced to express dependence runs in both Conditions. Its Recording can affect the task.

Each Condition supplies its own history. The Effect can reflect both setup and continuation. Inference conditional on one fixed history is outside the scope of the Verdict. More Runs sample continuations of the selected Recordings. They supply no new histories.

The confidence level concerns one comparison. It assumes fixed selection of the Plugin, Cases, and Graders. It does not cover selection across edits, Roles, Harnesses, or Pins. A reused Attempt supplies no new evidence.

## Shared Recordings

Suppose several Cases continue one order lookup. A wrong order can affect every branch. Count each Case equally in the estimate. For uncertainty, group Cases by the first Turn of the Conversation. A standalone Case forms its own group. Group only the completed pairs of the current Role and comparison. For a Pin, use the matched Cases and take their pinned scores as the fixed reference.

When Cases share a first Turn, use a bound that allows arbitrary dependence within a start at a fixed Run count. One shared start gives $[-1,1]$ and an `INCONCLUSIVE` Verdict. For $G$ independent starts, let $S_g = \sum_{i\in g} d_i$ and let $M$ be the largest group size. Then $|S_g|\le M$ and $\sum_g E[S_g]=N\mu_d$. Using sums preserves the weight of each Case even when group sizes differ.

### Design of the Bound

1. **Group by first Turn.** A mistake in the opening can affect every descendant. Splitting a group further would require assumptions about which later Turns remove that dependence. Sums give a group of six Cases six times the weight of a standalone Case. Averaging group means would change the question.
2. **Choose nonnegative factors.** A factor of one represents no change. A linear factor $1+S_g/c$ lets the expectation depend only on the expected total. Its minimum is $1-M/c$. Markov's inequality needs a nonnegative product. Taking $c\ge M$ ensures that every factor is nonnegative.
3. **Cover several sensitivities.** At $c=M$ a complete loss in a largest group erases the evidence for a gain. Larger scales soften that loss but also weaken evidence from gains. Each variance is at most $E[S_g^2]\le M^2$. Independence bounds the standard deviation of the sum by $M\sqrt G$. Doubling from $M$ reaches that reference in logarithmically many steps. Number the scales from $j=0$. The spacing and stopping point are engineering choices.
4. **Budget for both directions and every scale.** Equal protection in both directions gives each tail half the 5% risk. Favor sensitivity to consistent gains or losses at the smallest scale. Reserve a decreasing fraction of each tail for later scales without changing earlier allocations. Reserving half, then a third, then a quarter of the original budget gives consecutive differences $1/(j+1)-1/(j+2)$. They telescope to at most one. This schedule is a choice. The union bound only requires the sum of the prespecified allowances to fit the budget.
5. **Intersect across scales and span across methods.** The union bound controls any miss across scales and tails. When all scales cover the mean, their intersection retains it. Take the highest lower endpoint and lowest upper endpoint. Newcombe guards against few completed Runs. It has no joint allocation for tightening this intersection. Spanning both intervals preserves the full bound across starts. The paired interval assumes independent Cases and adds no protection required by this argument.

### Derivation

Set $c_j=M2^j$ through $j=\lceil\log_2\sqrt G\rceil$ and $a_j=0.025/((j+1)(j+2))$. For a fixed scale $c=c_j$ write $P_c=\prod_g(1+S_g/c)$. Independence and the arithmetic-geometric mean inequality give

$$E[P_c]=\prod_g(1+E[S_g]/c)\le\left(1+\frac{N\mu_d}{Gc}\right)^G.$$

By Markov's inequality the probability that $a_jP_c$ exceeds the right side is at most $a_j$. Take the $G$th root, subtract one, and multiply by $Gc/N$ to isolate $\mu_d$. Apply the same argument to the negated totals for the upper endpoint.

$$B_c(S,a_j)=\frac{Gc}{N}\left[(a_j P_c)^{1/G}-1\right],\qquad [B_c(S,a_j),-B_c(-S,a_j)].$$

If all counted Cases share one start, return the full range $[-1,1]$. For multiple starts, clip the intersection to that range. Calculate the product in log space to avoid overflow.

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
2. The planner then reads the completed Runs of the Role once. A new plan stops if fewer than two Cases count, if the shared starts rule out the target, or if the planning interval against the Baseline Condition gives a detectable effect of at most 0.1.
3. Otherwise the planner predicts the union interval at more Runs per Case. The Second Wave goes to the fewest Runs whose prediction meets the target, or else to `maxRuns`.
4. After the Second Wave, the Verdict reads every completed Run. No further Wave follows.

The Store keeps the planned Runs of a Role. The key covers the Role, the marks of the Generations of its First Wave, the Runs of that Wave, and `maxRuns`. `lite` caps `maxRuns` at the First Wave. An Invocation that reuses these Sessions thus plans the same Runs, also after an edit of a Grader. Two Invocations that plan one key at once both plan the Runs of the first. `--refresh` starts new Generations with new marks. It thus plans again. A stopped Harness stores no plan. The reason that the Waves stopped is not stored. It follows from the current scores.

The First Wave serves as an internal pilot. Its completed Runs count toward the Verdict. The planner decides only once. Deciding again after every Wave would let the stop follow the estimate. That inflates the false Verdicts.

Fast iteration on a Plugin rules out a separate pilot for choosing an inference method. An independent pilot would spend Sessions that cannot count toward the final comparison. The User would also wait for that choice before collecting fresh evidence. The First Wave can size the Second Wave. It cannot license a switch to whichever interval looks most favorable.

Simultaneous bounds for several candidate methods would require no extra pilot. They would have to share the error budget or justify joint coverage another way. Wider intervals can require more Runs or distinct starts. Ascendo fixes the Verdict rule before seeing scores. The allocation across scales inside the shared bound protects one prespecified rule.

The prediction splits the variance of the $d_i$ into the spread between the Cases and the noise of the Runs. This is the method-of-moments estimate of a one-way random-effects model:

- $v^{\text{plugin}}$ and $v^{\text{baseline}}$ are the variance of one Run score in each Condition: the mean sample variance over the Cases with at least two completed Runs in that Condition. Without such a Case, it is the bound $\mu(1 - \mu)$ of the pooled mean $\mu$. This bound only sizes the Waves. The Verdict never uses it.
- $n_i$ is the number of completed Runs of Case $i$ in a Condition. With equal Run counts, the sum below is the mean noise of the Cases. With errored Runs, each Case adds the noise of its own Runs.

$$\hat\sigma^2_{\text{between}} = \max\left(0,\ s_d^2 - \frac{1}{N} \sum_i \left(\frac{v^{\text{plugin}}}{n^{\text{plugin}}_i} + \frac{v^{\text{baseline}}}{n^{\text{baseline}}_i}\right)\right)$$

At $K$ Runs per Case, the paired part has the variance $\hat\sigma^2_{\text{between}} + (v^{\text{plugin}} + v^{\text{baseline}}) / K$. The Newcombe part keeps the pooled rate of each Condition over $N \cdot K$ Runs. The planning interval spans both parts and any bound across starts. The planner applies the same detectable effect formula to this interval at each Run count. The reported `detectable` uses the Verdict interval. It can be smaller than the planning estimate.

When Cases share a first Turn, their group sizes alone can rule out the precision target. For $\bar d\ge 0$, apply the arithmetic-geometric mean inequality to the observed factors at each scale. The distance to the lower bound satisfies

$$\bar d - B_{c_j}(S,a_j) \ge \left(\frac{Gc_j}{N}+\bar d\right)(1-a_j^{1/G}) \ge \frac{GM}{N}(1-0.0125^{1/G}).$$

For $\bar d<0$, apply the same argument to the upper bound. Clipping that side to the score range leaves a distance of at least 1 if the clip applies. Thus the longer side has a lower bound even if all Run noise disappears.

$$h \ge \min\left(1,\frac{GM}{N}(1-0.0125^{1/G})\right)$$

For planning, replace $N$ in the denominator with the number of selected Cases in the Role. An excluded Case can still complete a pair in the Second Wave. Recovery cannot decrease $M$ or $G(1-0.0125^{1/G})$. If this lower bound times the detectable effect factor exceeds the target, stop after the First Wave.

Otherwise, the planner holds the observed bound across starts fixed in every prediction. If every prediction misses the target, the Role goes to `maxRuns`. The First Wave can overestimate the observed spread. Recompute the interval from all completed pairs after the last Wave. A plan stored for the same Generations still takes precedence.

The Waves of a Role stop for one of four reasons:

| Reason        | Meaning                                                                                                     |
| ------------- | ----------------------------------------------------------------------------------------------------------- |
| `reached`     | The detectable effect from the planning interval is at most the target.                                     |
| `fell-short`  | The plan ended below `maxRuns`. The final planning interval still misses the target.                        |
| `max-runs`    | The Role reached `maxRuns`. More Runs would meet the target.                                                |
| `needs-cases` | Too few Cases count, shared starts rule out the target, or the Role hit `maxRuns` with no viable Run count. |

A Role that misses the target also names `needed` when the interval with endless Runs reaches the target: the fewest Runs per Case whose prediction reaches it, computed with the spread of every completed Run. `max-runs` always names it. Without it, the Waves of a Role at `maxRuns` stop with `needs-cases`. `needed` only informs the reader. No Wave runs it.

The stop reads only the width of the interval, never the Verdict. The Runs of a Role count planned Attempts, errored ones included. The Second Wave never runs an errored Attempt again. It starts at the next Attempt number.

`pnpm --filter @ascendo/runner simulate:calibration` runs the Waves and Verdicts of the Runner on synthetic Suites at zero Run cost. `--replications` sets the number of Suites per scenario with random outcomes. A scenario with fixed outcomes runs once. The samples use a fixed seed. Calibration checks report the 95% interval of each false-Verdict rate. The command exits with 1 when the whole interval of a calibration rate lies above 2.5%.

Calibration checks include shared first Turns, unequal group sizes, independent Run errors, branches below a shared first Turn, asymmetric gains with zero mean, and catastrophic Canary losses. They run the same planner and Verdict as a Suite. Diagnostics with real gains measure the cost in detection power. Other scenarios cover fractional scores, Pins, sparse regressions, rare Triggers, reuse, and selection among edits.

## Why the Planner Predicts the Paired Interval

The Verdict measures the mean Effect across the fixed mix of Cases. Opposite changes can cancel within a start. The planner retains the paired spread as a conservative budget check. Dropping it can reduce opportunities to detect a regression against a Pin or to observe a Grader violation. Neither a Pin nor enforcement chooses the budget.

Run `pnpm --filter @ascendo/runner simulate:branching` to reproduce the Pin and onboarding diagnostics with fixed seeds. The Pin diagnostic compares the same First Wave with the full plan. Each of 120 independent starts has two Cases. Plugin pass probabilities are 0.85 and 0.15. The Baseline reverses them. A fixed Plugin Pin scores 1 and 0.30 respectively. Both branches lose 15 percentage points against the Pin in expectation. In 10,000 synthetic Suites the First Wave detected 4,655 regressions. The full plan averaged five Runs per Case per Condition and detected 6,310. This illustrates the cost of a smaller budget. It gives no general power guarantee.

### Why Keep the Bound Across Starts?

A cluster-robust variance estimate (CR1) uses the observed spread across starts. It cannot rule out an unobserved rare failure. Consider 128 independent starts with four Targets each. Each Baseline Run passes independently with probability 0.99. Each Plugin start fails all its branches with probability 0.01. Otherwise every branch passes. The expected Effect is zero. The chance of seeing no failed Plugin start is $0.99^{128}$ or about 28%. Neither a small observed spread nor agreement among siblings warrants dropping the bound. That bound already protects the fixed Case mean under its assumptions. Adding CR1 introduces another estimate without a corresponding requirement.

### Nested Choices in a Conversation

A separate diagnostic covers ten Turns followed by a graded Case. Split 512 Cases evenly across 1, 8, 64, or 128 independent starts. For $b$ branches per start the last $\log_2 b$ Turns each offer two paths. Each Condition independently records a successful first Turn with probability 0.8. Each later Turn succeeds with probability 0.99 given a successful parent. Failure propagates to the whole subtree. Each Run after a successful history passes independently with probability 0.8.

Each layout uses 2,000 synthetic Suites per setting. The Plugin either leaves all probabilities unchanged or raises one probability from 0.8 to 0.96. Changing the opening or the final reply gives the same expected Effect of about 0.117. At 128 starts the Verdict detects the opening gain in 681 Suites and the reply gain in 340. At one start every Verdict is `INCONCLUSIVE`. Ignoring ancestry on the same completed Runs gives 652 false `IMPROVED` Verdicts in the 2,000 Suites without a gain.

Moving the splits immediately after the first Turn reduces the history shared by sibling Cases. At 64 starts the reply gain reaches `IMPROVED` in 173 Suites instead of 83. The layout uses 4,032 Turns per Condition instead of 1,344. The first Turn still determines membership.

### What a First Wave Can Identify

One Recording per Turn and Condition leaves two sources of variation confounded. A difficult scenario can fail predictably on every fresh history. A different scenario can fail because of a mistake in the selected Recording. The same observed history and all its continuations are compatible with either cause. Repeating Runs from that history cannot separate them.

Repeated Recordings would spend Sessions that could otherwise sample more continuations. The First Wave alone cannot tell which allocation would improve precision. Each Invocation records a Turn once per Generation. A claim conditional on a fixed history, repeated Recordings, and a Suite setting for choosing a statistical method are outside this design.

## Sources

- [A Practitioner's Guide to Cluster-Robust Inference](https://www.econ.ucdavis.edu/faculty/cameron/research/Cameron_Miller_JHR_2014_July_09.pdf) (Cameron and Miller) covers inference with dependence within clusters.
- [A Unified Recipe for Deriving (Time-Uniform) PAC-Bayes Bounds](https://www.jmlr.org/papers/v24/23-0401.html) (Chugg, Wang, and Ramdas, 2023), Lemma 2 on the reverse Ville inequality.
- [Adding Error Bars to Evals](https://arxiv.org/abs/2411.00640) (Miller, 2024): paired differences over the Cases, their standard error, and the power analysis.
- [Probable Inference, the Law of Succession, and Statistical Inference](https://doi.org/10.1080/01621459.1927.10502953) (Wilson, 1927): the Wilson interval.
- [Interval Estimation for the Difference Between Independent Proportions](<https://doi.org/10.1002/(SICI)1097-0258(19980430)17:8%3C873::AID-SIM779%3E3.0.CO;2-I>) (Newcombe, 1998): the Newcombe interval of a difference of rates.
- [A Better Bound on the Variance](https://doi.org/10.1080/00029890.2000.12005203) (Bhatia and Davis, 2000): the variance bound for fractional scores.
- [Non-Inferiority Clinical Trials](https://www.fda.gov/regulatory-information/search-fda-guidance-documents/non-inferiority-clinical-trials) (FDA): the non-inferiority margin.
- [Counterfactual Trace Auditing of LLM Agent Skills](https://arxiv.org/abs/2605.11946): the ceiling of the Baseline pass rate. Above it, a task shows no gain.
