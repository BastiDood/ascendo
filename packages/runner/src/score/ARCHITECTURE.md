# Scoring

The question is the mean Change across Cases of a Role. A pass rate discards partial credit. Pooling all Runs can overweight Cases that happened to receive more Attempts. Counting replies as independent can overstate the evidence when one failed premise affects a whole Conversation.

## Scores

A Run scores the weighted mean of its Graders. Full credit is 1. An Assertion earns 1 for Pass. A Metric keeps its value. An Unavailable Grader allows any credit from zero to one. A Judge earns one only for a confirmed Pass. Its tally contributes a single Grader outcome even if several Votes were Unavailable. A confirmed miss on a `zeroOnFailure` Grader zeroes the Run even at weight zero.

The lower score gives every Unavailable Grader zero. The upper score gives each one full credit. Nonnegative weights make the mean monotone in every grade. An Unavailable required check can lower the entire score to zero. Its Pass leaves the other requirements intact. A confirmed miss on another required check therefore fixes both endpoints at zero. With no positive weights both endpoints are zero. Only a lower score of one establishes a Pass. Pass rates and reliability describe confirmed Passes.

Omitting a Blocked Target would select for Conversations that went well. It contributes zero. A Blocked Canary supplies no measurement of the behavior it protects. Its missing score is handled conservatively in the Verdict. Summary means include only Cases with Counted Runs. A Saturated Target requires passes on every planned Run of both Conditions. One interrupted Attempt can hide a miss. The report distinguishes the chance of at least one pass in $k$ Runs ([`pass@k`](https://arxiv.org/abs/2107.03374)) from the chance of all $k$ passing ([`pass^k`](https://arxiv.org/abs/2406.12045)). Each Case and Condition has a Wilson interval for its pass rate.

The choice of `zeroOnFailure` defines what the Verdict measures. A weighted mean lets credit on one Grader offset a loss on another. The [OECD and JRC handbook on composite indicators](https://doi.org/10.1787/9789264043466-en) calls this compensability. A Suite can rule it out for a necessary condition. A refund to the wrong account has no value even if the amount is correct. At weight zero the account check can invalidate the refund without adding credit for a Pass. Fix this choice before observing scores. The result stays in $[0,1]$. A Verdict concerns the resulting score. An Unavailable check can widen the bounds enough to prevent a decision.

## Verdicts

The Mode sets the first complete Attempt eligible for a Verdict against the Baseline. A Role that reaches the limit without one is `INCONCLUSIVE`. This cannot establish absence of an effect. Define the Canary margin $\delta=0.1$.

A Verdict describes only the Cases in the comparison.

The advance advisory projects one perfect Plugin Attempt through `maxRuns` using the same Conversation weights and stakes. Every required Baseline scores zero. Skipped Baselines keep their conservative bounds. At the limit the report repeats the projection using the actual Baseline coverage of each Attempt. Catch-up can change that coverage even if a replacement removes the original loss. Neither projection changes the number of Attempts.

An Unavailable prerequisite leaves the dependent Run unscored. Its Attempt contributes the full unit interval to the Verdict so later Attempts remain usable. An interrupted Invocation still leaves the affected Role inconclusive. A Baseline collected after a loss can make the preceding Attempts look decisive while the Attempt that exposed the loss is incomplete. The report retains the measurements without making that claim.

### Evidence

Each Attempt compares the Plugin score of a Case with its Baseline score of the same Attempt number. The Runs of one Conversation in one Attempt share replies. They therefore count as one result. For Conversation $g$ with $n_g$ Cases of the Role, let $c_g$ be the mean change of these Cases. The Verdict asks about the mean change over all Cases. Every Case thus counts equally. A longer Conversation weighs more.

The evidence compares the mean change with a bound $m$. Each Conversation contributes a factor for each stake.

- $s$ is a stake. It is the part that a product bets on each result.
- $q_s$ is the share of the evidence that starts on stake $s$.
- $x_g$ is the result of Conversation $g$. It is $\frac{c_g - m}{1 + m}$ in the evidence $E_{>m}$ that the change lies above $m$. It is $\frac{m - c_g}{1 - m}$ in the evidence $E_{<m}$ that it lies below $m$. It is never below -1.
- $B$ is the mean of the two largest $n_g$ of the Role or the sole size when there is only one Conversation.
- $b_g = \max(B, n_g)$ is the base of Conversation $g$.
- $d$ is the mean of all $b_g$.
- $F_g$ is the factor of Conversation $g$ for one stake.
- $E$ is the evidence in one direction.

$$F_g = 1 + \frac{s \, n_g x_g + s^2 (b_g - d)}{d} \qquad E = \sum_s q_s \prod_g F_g$$

The product runs over every Conversation in every complete Attempt. The share for a stake applies to its entire product.

With Conversations of one size, $b_g = d = n_g$ and $F_g = 1 + s \, x_g$.

The decision threshold is 40 in each direction.

| Verdict     | Role     | Evidence    |
| ----------- | -------- | ----------- |
| `IMPROVED`  | `target` | $E_{>0}$    |
| `SUSTAINED` | `canary` | $E_{>-0.1}$ |
| `REGRESSED` | both     | $E_{<0}$    |

### Why Repeated Looks Are Safe

For $0\le s\le1$, every factor is nonnegative. The largest Conversation has size at most $2B$ and $B\le d$. Thus $n_g\le b_g\le 2d$. The bound $x_g\ge-1$ gives

$$d F_g \ge (1-s^2)d-s(1-s)b_g \ge (1-s)^2d.$$

Under the null for the upper direction, the conditional expectation of $\sum_g n_g x_g$ given prior Attempts is at most zero. The lower direction reverses the comparison. The adjustments sum to zero since $d$ is the mean base. The expected factors within one complete Attempt therefore average at most one. By conditional independence their product has expectation equal to the product of those expectations. The arithmetic-geometric mean inequality bounds that product by one.

At complete Attempt boundaries each stake therefore gives a nonnegative supermartingale with initial value one. A fixed mixture preserves this property. Ville's inequality bounds the probability of ever reaching 40 by $1/40$ in that direction. This justifies looking after each complete Attempt. It does not justify selecting Cases or stakes after seeing their scores.

### Choice of Stakes

Large stakes can detect a large effect in few Attempts. Smaller stakes preserve sensitivity to small effects. The shares $q_s$ sum to 1.

| Evidence          | Stakes           | Shares               |
| ----------------- | ---------------- | -------------------- |
| Target, both ways | 0.3, 0.6, 0.9    | 0.1, 0.2, 0.7        |
| Canary, $E_{>m}$  | 0.4, 0.7, 0.9, 1 | 0.05, 0.1, 0.15, 0.7 |
| Canary, $E_{<m}$  | 0.25, 0.6, 0.95  | 0.1, 0.2, 0.7        |

One percent of the shares goes to six smaller stakes. Each one is half of the one before. The stakes are fixed from simulated Suites. Fitting them to the measured Runs would invalidate the bound. 7 Targets that pass only with the Plugin give `IMPROVED`. 37 Canaries that pass give `SUSTAINED`. Both numbers count Runs with different Root Cases or different Attempts. They assume Conversations with the same number of Cases of the Role.

### Uneven Conversations

A Conversation that is longer than the others costs evidence. The loss of its Cases could hide behind many passing single Cases. The Verdict must therefore see it more often. The table gives 40 single Canaries at a pass rate of 99% beside one longer Conversation. It isolates the cost of unequal sizes by allowing a decision after every Attempt up to five.

| Cases of the Longer Conversation | `SUSTAINED` within 5 Attempts | Mean Attempts |
| -------------------------------- | ----------------------------- | ------------- |
| None                             | 100%                          | 1.6           |
| 2                                | 100%                          | 2.1           |
| 6                                | 96%                           | 4.0           |

$B$ decides how much a single long Conversation weakens all others. With the largest size as $B$, the last row falls to 76%. A smaller $B$ makes the factors of ordinary Suites too unequal. For a small stake, the term with $s^2$ is much smaller than the gain. A small steady change is therefore proven at last. Equal weights for all Conversations were rejected. The Verdict would then leave out how many Cases a broken Conversation holds. Gao et al. prove that only stakes in proportion to the number of Cases fit a question about the mean of all Cases. The term with $s^2$ goes beyond their method. The calibration covers it.

### Reading Order

- The Verdict reads an Attempt only when every Case of the Role has a result for it. It would otherwise describe other Cases from one Attempt to the next.
- Each decision uses all complete Attempts through the current depth. A Baseline that catches up after a loss can make an earlier prefix look decisive. Reopening that prefix would discard the loss that prompted the comparison. `attempts` of the Verdict tells how many it used.
- A loss can be proven and still be below the margin. The Verdict is then `REGRESSED`. `withinMargin` says that the loss is small.

### Missing Scores

[Horowitz and Manski (1998)](https://doi.org/10.1016/S0304-4076%2897%2900077-8) describe how to bound a quantity when missing observations prevent a point estimate. For each missing Canary score the Verdict allows the whole unit interval. Each direction uses the endpoint least favorable to its claim. Every factor is nonnegative and monotone in that direction. Its product therefore cannot exceed the product for any completion of the same Attempts. This argument requires no assumption that missing scores resemble observed scores. The bounds describe missing information before accounting for sampling uncertainty. The same argument applies to a partially measured Run. A gain uses the lower Plugin score minus the upper reference score. A loss uses the upper Plugin score minus the lower reference score. The Scheduler uses these same bounds.

- **Blocked Target.** It scores 0.
- **Blocked Canary.** The evidence uses the score that is worst for the Verdict in question. The reported means leave the Run out. A Canary that no Plugin Attempt reached prevents `SUSTAINED`.
- **Canary without a Baseline Run.** Its Baseline counts as 1 for `SUSTAINED`. No Baseline can score more. For `REGRESSED`, it counts as 0. A Canary thus never regresses against a Baseline that did not run.

### Optional Canary Baselines

To decide whether a loss of credit requires catch-up, set each optional missing Baseline score to 1 in both directions. This minimizes the evidence for `SUSTAINED` and maximizes the evidence for `REGRESSED`. Both tests can cross their thresholds together. A proven loss takes precedence even within the margin. Checking only non-inferiority could therefore hide a regression.

If the Verdict is still `SUSTAINED`, no possible result of those Baseline Runs can change it at this depth. Keep the observed bounds of any Baseline that ran. The projection supplies no measurement to the report or a Pin. Skipping the Runs can widen the interval and leave the estimate absent.

### Interval

The interval of a Verdict holds every mean change $m$ that neither $E_{>m}$ nor $E_{<m}$ rules out with a value of 40. It comes from the same evidence as the Verdict. At an eligible decision point a Target is `IMPROVED` exactly when the lower bound lies above 0. Its confidence is 95% with 2.5% on each side. If every Plugin Run passes and no Baseline runs, the upper bound stays at 1.

### Against the Pin

The reference is the pinned Case mean. Use only new Runs and read the whole comparable sample once. This comparison never requests work. A common depth keeps each Case equally weighted. Choose the depth that includes the most Runs. Break ties in favor of more Cases. Use the last Runs so branches of one Conversation stay aligned. The choice uses no score.

Both Roles use the same non-regression margin. A loss beyond $\delta$ gives `REGRESSED`. A proven gain gives `IMPROVED`. Otherwise a proven Change above $-\delta$ gives `SUSTAINED` if every Case was reached. These bounds treat the reference as fixed. They cannot remove noise in the pinned sample.

## Assumptions

- **Fixed comparison.** The 2.5% bound in each direction applies to one Plugin Set, one set of Cases, and one set of Graders. They do not cover a choice among several edits, Harnesses, or Pins. A reused Attempt supplies no new evidence.
- **Independent Conversations.** Conditional on earlier Attempts, Conversations are independent and the null bound must still hold for the next Attempt. A provider problem that hits many Runs at once breaks this assumption. No rule can detect it.
- **One model.** Both Conditions must run on the same model. The model ID is part of the Chain Key. A new ID thus starts new Attempts in both. The digest covers only the name. An alias such as `opus` moves to newer models. A stored Baseline then compares two models. Full IDs reduce this risk. Chettupalli and Dingari simulate a Baseline from an older model. Every rule that they test then admits useless skills in at least 65% of the exams.
- **Representative Cases.** The mix of Cases determines the question. The author decides how often the Suite asks the same one.

A Saturated Target offers no room for improvement. Its zero Change dilutes a positive mean gain. As a Canary it can support `SUSTAINED`. More Attempts reduce uncertainty on the same questions. More Root Cases can also expose failures that the original Suite never asks about.

## Calibration

`pnpm --filter @ascendo/runner simulate:calibration` runs the Scheduler and the Verdicts of the Runner on synthetic Suites at zero Run cost. `--replications` sets the number of Suites per scenario. The samples use a fixed seed. Calibration checks report the 95% interval of each false-Verdict rate. The command exits with 1 when the whole interval of a calibration rate lies above 2.5%.

Calibration checks cover independent Runs, shared replies, uneven Conversations, Blocked Runs, fractional scores, Pins, and Canary losses at the margin. They cover `lite`, `full`, and a much higher `maxRuns`. Diagnostics measure the detection power, rare Triggers, reuse after edits, and selection among edits.

### Repeatability

The same Plugin mean can come from occasional misses on every Case or persistent misses on a few Cases. The diagnostic gives both Modes the same binary draws for 20 and 529 independent Targets. One control fixes each Plugin result at its first draw. A second control rotates these draws across Cases on each Attempt. The pass count stays identical in both controls. These dependent draws illustrate repeatability only. They supply no calibration guarantee. Each Case has one Grader and every outcome is known. The diagnostic counts Cases with both passes and misses and Cases below each of two pass rates.

At a Plugin pass probability of 90%, a minimum pass rate of two thirds fails on a single miss in one Attempt. In three independent Attempts it needs at least two misses. Its probability is $3(0.1)^2(0.9)+(0.1)^3=0.028$. Requiring every Run to pass reverses the effect. The chance of a miss rises from 10% to $1-0.9^3=27.1$%. Neither rate changes for a fixed result. A larger sample can expose variation without making every requirement easier to meet.

## Sources

- [Estimating Means of Bounded Random Variables by Betting](https://arxiv.org/abs/2010.09686) (Waudby-Smith and Ramdas, 2024) covers the products of bounded factors and their intervals.
- [Sequential Stratified Inference for the Mean](https://arxiv.org/abs/2409.06680) (Spertus et al., 2024) describes evidence for a weighted mean over independent groups.
- [Game-Theoretic Statistics and Safe Anytime-Valid Inference](https://arxiv.org/abs/2210.01948) (Ramdas et al., 2023) covers evidence that holds whenever someone reads it.
- [Anytime-Valid LLM Leaderboards via Benchmark-weighted and Block-Factorized e-Processes](https://arxiv.org/abs/2609.32248) (Gao et al., 2026) addresses repeated passes over a fixed set of Cases that share replies in groups.
- [Certifying That an Agent Skill Helps](https://arxiv.org/abs/2611.40028) (Chettupalli and Dingari, 2026) studies the same kind of evidence for single skills and what a stale Baseline does to it.
- [Adding Error Bars to Evals](https://arxiv.org/abs/2411.00640) (Miller, 2024) covers paired differences and results that depend on each other.
- [Probable Inference, the Law of Succession, and Statistical Inference](https://doi.org/10.1080/01621459.1927.10502953) (Wilson, 1927) derives the Wilson interval.
- [Non-Inferiority Clinical Trials](https://www.fda.gov/regulatory-information/search-fda-guidance-documents/non-inferiority-clinical-trials) (FDA) discusses the non-inferiority margin.
