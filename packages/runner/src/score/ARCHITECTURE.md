# Scoring

This subsystem turns the Grader scores of the Runs into scores and Verdicts. The Scheduler asks it after each Attempt whether a Role has its Verdict.

## Scores

- A Grader score is a number from 0 to 1. An Assertion scores one for Pass and zero for Fail or Unavailable. An available Metric keeps its value. An Unavailable Metric scores zero. The summary counts Unavailable results separately. A Judge returns 1 when more than half of its Votes are `PASS`. A tie therefore fails.
- The Run score is the weighted mean of the Grader scores.
- A Grader with `zeroOnFailure: true` sets the Run Score to 0 if it scores below 1. Enforcement alone leaves the weighted mean and pass unchanged. A zero-weight check can therefore flag a Case whose Runs all passed.
- A Grader passes in a Run when its score is at or above the threshold of 1. A Run passes when its score is at or above the threshold.
- An Errored Run is reported. No summary counts it.
- A Blocked Run of a Target counts with a score of 0 from every Grader of its Case. No Grader of the Case saw a reply. Each Assertion and Metric is Unavailable. A requirement on such a Grader can therefore stay Unresolved. A Blocked Plugin Run itself already fails the command.
- A Blocked Run of a Canary counts in no summary. An earlier message failed. The Run says nothing about what the Plugin did to the Canary.
- The report gives the mean score, `pass@k`, and `pass^k` of each Grader, each Case, and each Role. `pass^k` measures reliability: the chance that $k$ Runs all pass.
- The report gives the Wilson interval of the pass rate of each Condition of each Case.
- The aggregates of a Role count only the Cases with at least one Counted Run. The report lists the left-out Cases in `excluded`. A summary without a Counted Run has no `mean`.

## Verdicts

The report of either Mode gives one Verdict for each Role that has a Case. It gives none when a Run errored. The Verdict compares the mean Run scores of the Conditions, not the pass rates. A Run score keeps partial credit. It carries more information than a pass.

| Verdict        | Role     | Meaning                                                           |
| -------------- | -------- | ----------------------------------------------------------------- |
| `IMPROVED`     | `target` | The Plugin raised the mean score.                                 |
| `SUSTAINED`    | `canary` | The mean loss is below the margin $\delta$ of 0.1.                |
| `REGRESSED`    | both     | The Plugin lowered the mean score.                                |
| `INCONCLUSIVE` | both     | The Attempts prove none of these. It is no evidence of no effect. |

A Verdict describes the Cases of the Suite. More Attempts can reduce uncertainty about those Cases. They cannot reveal failures on starting points that the Suite omits.

### Evidence

Each Attempt compares the Plugin score of a Case with its Baseline score of the same Attempt number. The Runs of one Conversation in one Attempt share replies. They therefore count as one result. For Conversation $g$ with $n_g$ Cases of the Role, let $c_g$ be the mean change of these Cases. The Verdict asks about the mean change over all Cases. Every Case thus counts equally. A longer Conversation weighs more.

The evidence compares the mean change with a bound $m$. These symbols describe it:

- $s$ is a stake. It is the part that a product bets on each result.
- $q_s$ is the share of the evidence that starts on stake $s$.
- $x_g$ is the result of Conversation $g$. It is $\frac{c_g - m}{1 + m}$ in the evidence $E_{>m}$ that the change lies above $m$. It is $\frac{m - c_g}{1 - m}$ in the evidence $E_{<m}$ that it lies below $m$. It is never below -1.
- $B$ is the mean of the two largest $n_g$ of the Role.
- $b_g = \max(B, n_g)$ is the base of Conversation $g$.
- $d$ is the mean of all $b_g$.
- $F_g$ is the factor of Conversation $g$ for one stake.
- $E$ is the evidence in one direction.

$$F_g = 1 + \frac{s \, n_g x_g + s^2 (b_g - d)}{d} \qquad E = \sum_s q_s \prod_g F_g$$

The product runs over every Conversation of every Attempt.

With Conversations of one size, $b_g = d = n_g$ and $F_g = 1 + s \, x_g$.

A Verdict holds when its evidence reaches 40:

| Verdict     | Role     | Evidence    |
| ----------- | -------- | ----------- |
| `IMPROVED`  | `target` | $E_{>0}$    |
| `SUSTAINED` | `canary` | $E_{>-0.1}$ |
| `REGRESSED` | both     | $E_{<0}$    |

If the mean change does not lie above $m$, the sum of $n_g x_g$ has an expected value of at most 0. The sum of $b_g - d$ is 0. The expected factors of an Attempt thus average at most 1. The product of numbers with such a mean is at most 1. The Conversations are independent. The expected product is therefore at most 1 too. No factor is negative. The product then reaches 40 in at most 1 of 40 comparisons. This holds whenever someone reads it. The Scheduler can therefore look after each Attempt without raising the rate of false Verdicts.

A stake $s$ says how large an effect the product looks for. A large one proves a large effect with few Attempts. A small one proves a small effect at all. The shares $q_s$ sum to 1:

| Evidence          | Stakes           | Shares               |
| ----------------- | ---------------- | -------------------- |
| Target, both ways | 0.3, 0.6, 0.9    | 0.1, 0.2, 0.7        |
| Canary, $E_{>m}$  | 0.4, 0.7, 0.9, 1 | 0.05, 0.1, 0.15, 0.7 |
| Canary, $E_{<m}$  | 0.25, 0.6, 0.95  | 0.1, 0.2, 0.7        |

One percent of the shares goes to six smaller stakes. Each one is half of the one before. The parameters came from simulated Suites before any real Suite ran under them. 7 Targets that pass only with the Plugin give `IMPROVED`. 37 Canaries that pass give `SUSTAINED`. Both numbers count Runs with different Root Cases or different Attempts. They assume Conversations with the same number of Cases of the Role.

### Uneven Conversations

A Conversation that is longer than the others costs evidence. The loss of its Cases could hide behind many passing single Cases. The Verdict must therefore see it more often. The table gives 40 single Canaries at a pass rate of 99% beside one longer Conversation:

| Cases of the Longer Conversation | `SUSTAINED` within 5 Attempts | Mean Attempts |
| -------------------------------- | ----------------------------- | ------------- |
| None                             | 100%                          | 1.6           |
| 2                                | 100%                          | 2.1           |
| 6                                | 96%                           | 4.0           |

$B$ decides how much a single long Conversation weakens all others. With the largest size as $B$, the last row falls to 76%. A smaller $B$ makes the factors of ordinary Suites too unequal. For a small stake, the term with $s^2$ is much smaller than the gain. A small steady change is therefore proven at last. Equal weights for all Conversations were rejected. The Verdict would then leave out how many Cases a broken Conversation holds. Gao et al. prove that only stakes in proportion to the number of Cases fit a question about the mean of all Cases. The term with $s^2$ goes beyond their method. The calibration covers it.

### Reading Order

- The Verdict reads an Attempt only when every Case of the Role has a result for it. It would otherwise describe other Cases from one Attempt to the next.
- The first Attempt that proves a Verdict decides. No later Attempt changes it. `attempts` of the Verdict tells how many it used.
- A loss can be proven and still be below the margin. The Verdict is then `REGRESSED`. `withinMargin` says that the loss is small.

### Missing Scores

- **Blocked Target.** It scores 0.
- **Blocked Canary.** The evidence uses the score that is worst for the Verdict in question. The reported means leave the Run out. A Canary that no Plugin Attempt reached prevents `SUSTAINED`.
- **Canary without a Baseline Run.** Its Baseline counts as 1 for `SUSTAINED`. No Baseline can score more. For `REGRESSED`, it counts as 0. A Canary thus never regresses against a Baseline that did not run.

### Interval

The interval of a Verdict holds every mean change $m$ that neither $E_{>m}$ nor $E_{<m}$ rules out with a value of 40. It comes from the same evidence as the Verdict. A Target is `IMPROVED` exactly when the lower bound lies above 0. Its confidence is 95% with 2.5% on each side. Without a Baseline Run, nothing bounds the change of a Canary from above.

### Against the Pin

A Pin comparison judges each Condition against the pinned mean of each Case with the same evidence. It reads only the Runs that did not end with a pinned Session. The pinned ones would confirm themselves. Nothing starts or stops for this comparison. It therefore reads each new Run once.

Each Case must supply the same number of Runs. The mean change would otherwise describe a different mix of Cases. The comparison picks the number that reads the most Runs. It leaves out the Cases that have fewer. On a tie, it picks the one with more Cases. The choice depends on no score. Each Case supplies its last Runs. The Cases of one Conversation thus read the same Attempts.

The pinned mean is itself a measurement. A smaller loss can be chance. Both Roles are therefore `REGRESSED` only when the loss exceeds $\delta$. They are `IMPROVED` above 0 and `SUSTAINED` above $-\delta$.

## Assumptions

- **Fixed comparison.** The 2.5% in each direction hold for one Plugin, one set of Cases, and one set of Graders. They do not cover a choice among several edits, Harnesses, or Pins. A reused Attempt supplies no new evidence.
- **Independent Conversations.** Only Cases with the same Root Case share replies. A provider problem that hits many Runs at once breaks this assumption. No rule can detect it.
- **One model.** Both Conditions must run on the same model. The model ID is part of the Chain Key. A new ID thus starts new Attempts in both. The digest covers the name and not what it resolves to. An alias such as `opus` moves to newer models. A stored Baseline then compares two models. The documents tell the User to write full IDs. Chettupalli and Dingari simulate a Baseline from an older model. Every rule that they test then admits useless skills in at least 65% of the exams.
- **Representative Cases.** The mix of Cases determines the question. The author decides how often the Suite asks the same one.

## Flags

`SATURATED` marks a Target whose Runs all pass in both Conditions. A Blocked or an Errored Run prevents it. The Plugin has no room to improve such a Case. A change of 0 leaves the evidence as it is. The Case still lowers the reported mean gain and needs Sessions in both Conditions. As a Canary, it adds evidence for `SUSTAINED` and usually needs no Baseline Run.

## Undecided Roles

More Root Cases help more than more Attempts. An Attempt repeats the same questions. A Root Case adds a new one. Both add results to the evidence. A flaky Canary removes more evidence than several passing ones add.

## Calibration

`pnpm --filter @ascendo/runner simulate:calibration` runs the Scheduler and the Verdicts of the Runner on synthetic Suites at zero Run cost. `--replications` sets the number of Suites per scenario. The samples use a fixed seed. Calibration checks report the 95% interval of each false-Verdict rate. The command exits with 1 when the whole interval of a calibration rate lies above 2.5%.

Calibration checks cover independent Runs, shared replies, uneven Conversations, Blocked Runs, fractional scores, Pins, and Canary losses at the margin. They cover the default limit and a much higher one. Diagnostics measure the detection power, rare Triggers, reuse after edits, and selection among edits.

## Sources

- [Estimating Means of Bounded Random Variables by Betting](https://arxiv.org/abs/2010.09686) (Waudby-Smith and Ramdas, 2024): the products of bounded factors and their intervals.
- [Sequential Stratified Inference for the Mean](https://arxiv.org/abs/2409.06680) (Spertus et al., 2024): evidence for a weighted mean over independent groups.
- [Game-Theoretic Statistics and Safe Anytime-Valid Inference](https://arxiv.org/abs/2210.01948) (Ramdas et al., 2023): evidence that holds whenever someone reads it.
- [Anytime-Valid LLM Leaderboards via Benchmark-weighted and Block-Factorized e-Processes](https://arxiv.org/abs/2609.32248) (Gao et al., 2026): repeated passes over a fixed set of Cases that share replies in groups.
- [Certifying That an Agent Skill Helps](https://arxiv.org/abs/2611.40028) (Chettupalli and Dingari, 2026): the same kind of evidence for single skills and what a stale Baseline does to it.
- [Adding Error Bars to Evals](https://arxiv.org/abs/2411.00640) (Miller, 2024): paired differences and results that depend on each other.
- [Probable Inference, the Law of Succession, and Statistical Inference](https://doi.org/10.1080/01621459.1927.10502953) (Wilson, 1927): the Wilson interval.
- [Non-Inferiority Clinical Trials](https://www.fda.gov/regulatory-information/search-fda-guidance-documents/non-inferiority-clinical-trials) (FDA): the non-inferiority margin.
