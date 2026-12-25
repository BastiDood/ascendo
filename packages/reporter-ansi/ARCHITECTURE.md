# ANSI Reporter

This package renders a report as terminal lines and renders the progress line of each finished Run. It consumes the contract of `@ascendo/reporter`. The CLI requires it.

The caller passes the styling. The CLI styles only an output stream that takes color. A pipe and `NO_COLOR` therefore get plain text.

Grader Requirements Failed and Unresolved Evidence list the Case ID, Grader ID, and affected Evidence before any drops. Empty lists stay hidden. A red warning triangle marks failed requirements. An absolute Plugin requirement names its policy and lists known failures, Unavailable checks, and other incomplete Attempts separately.

Pass Rate Drops precedes the Roles when any Case lost ground. Each Role separates its estimated detectable effect from the Run count and guidance. The JSON report keeps the Wave stop codes. Plugin Runs groups Trigger diagnostics and errors by Case and source.

Grader Pass Rates follows the Roles. It shows Baseline and Plugin pass counts. A Condition with Unavailable checks shows Pass, Fail, and Unavailable counts with its possible pass rate range. Plugin Effect subtracts the Baseline pass rate from the Plugin pass rate. A Pin row shows the pinned counts and effect for a matched Grader. Each value in Changes Since Pin subtracts the pinned Plugin Effect from the current one. The table omits columns with no observations. A dash marks a missing value. Square brackets distinguish changes from absolute values even without color.

Grader Comparisons lists comparative requirement policies with their thresholds, possible signed Changes, and decisions. Unresolved entries show the reason. A Plugin Effect requirement beyond the observed ceiling shows Unattainable and the maximum possible Change. Grader Requirements lists `minPassRate`, `maxFailureRate`, and `minResolutionRate` for each Case and Grader. Each active row shows the threshold, possible rate over planned Runs, counts by outcome, and decision. Runs to Check lists Unavailable checks with their rationales even for a passing Run.

Disclosed Runs and Recordings follows Pessimized Runs and Recordings. A warning of a Recording appears once however many Runs continue it. Each disclosed entry names the declared programs of each Plugin with each call and each line of output that named them.

Harness Version Mismatches counts the affected Runs per Condition. The progress line of an affected Run has a mark. The terminal does not list the versions of a single Run.

Grader pass rate changes print with two decimal places, such as `+1.00%` or `0.00%`. A change that rounds to zero has neutral styling. A pass count shows passes over Runs, such as `0/3`.

Root Recordings gives the count of distinct first Recordings per Condition and the number of counted Cases that continue a Turn. When Cases share a first Turn, the report gives the largest number that share a common ancestor Turn out of all counted Cases. Distinct Starts counts each first Turn once and each standalone Case once. The Verdict interval accounts for shared starts. A single shared start explains why more Runs cannot resolve the Verdict. For shared starts the Wave guidance explains that planning also checks the spread across Cases.

Literal backticks delimit commands, flags, settings, globs, paths, and identifiers in the rendered lines. Raw calls, Tool outputs, Session errors, and Grader rationales keep the text they carry.

## Turns

The Turns section precedes Plugin Runs. It lists each Turn with Triggers or assertions and the number of Cases that continue it. Triggers read as they do for a Case. Their counts cover Recordings. The checks of each Recording follow with any Cases they block. Unavailable checks appear with their rationale. An incomplete Role shows the available Case means without a Verdict.
