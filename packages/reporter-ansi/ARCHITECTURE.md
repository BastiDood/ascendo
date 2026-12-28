# ANSI Reporter

This package renders a report as terminal lines and renders the progress line of each finished Run. It consumes the contract of `@ascendo/reporter`. The CLI requires it.

The caller passes the styling. The CLI styles only an output stream that takes color. A pipe and `NO_COLOR` therefore get plain text.

Grader Requirements Failed and Unresolved Evidence list the Case ID, Grader ID, and affected Evidence before any drops. Empty lists stay hidden. A red warning triangle marks failed requirements. An absolute Plugin requirement names its policy and lists known failures, Unavailable checks, and other incomplete Attempts separately.

Score Drops precedes the Roles when the mean score of any Case fell. It gives the scores of each Attempt and how often each Condition reached the Case. A Repeated Drop has a mark of its own. No Verdict follows when a Run errored. It says why. The Roles still show the scores of every Case. Each Role gives the number of Attempts that its Verdict used. An undecided Role names what would help. A Role of Canaries without a Baseline Run shows no Baseline column. Saturated Targets follows the Roles with the Run counts and the advice to set `role: canary`. Plugin Runs groups Trigger diagnostics and errors by Case and source.

Grader Pass Rates follows the Roles. It shows Baseline and Plugin pass counts. A Condition with Unavailable checks shows Pass, Fail, and Unavailable counts with its possible pass rate range. Plugin Effect subtracts the Baseline pass rate from the Plugin pass rate. A Pin row shows the pinned counts and effect for a matched Grader. Each value in Changes Since Pin subtracts the pinned Plugin Effect from the current one. The table omits columns with no observations. A cell without a value stays empty. Square brackets distinguish changes from absolute values even without color.

Grader Comparisons lists comparative requirement policies with their thresholds, possible signed Changes, and decisions. Unresolved entries show the reason. A Plugin Effect requirement beyond the observed ceiling shows Unattainable and the maximum possible Change. Grader Requirements lists `minPassRate`, `maxFailureRate`, and `minResolutionRate` for each Case and Grader. Each active row shows the threshold, possible rate over all Attempts, counts by outcome, and decision. A row names how many Attempts were interrupted. Runs to Check lists Unavailable checks with their rationales even for a passing Run.

Disclosed Runs follows Pessimized Runs. Each entry covers every Session of its Run. A disclosed entry names the declared programs of each Plugin with each call and each line of output that named them.

Harness Version Mismatches counts the affected Runs per Condition. The progress line of an affected Run has a mark. The terminal does not list the versions of a single Run.

Grader pass rate changes print with two decimal places, such as `+1.00%` or `0.00%`. A change that rounds to zero has neutral styling. A pass count shows passes over Runs, such as `0/3`.

Attempts That Went On has one row for each earlier message of a Case. It gives the Attempts that went on after this message out of those that sent it for each Condition. Runs to Check also lists the Blocked Runs. Each entry names the message with each failed Blocking Grader and its rationale or Votes. An errored Run names the message of the failed Session. A Blocked Baseline Run of a Target appears only in the table.

Literal backticks delimit commands, flags, settings, globs, paths, and identifiers in the rendered lines. Raw calls, Tool outputs, Session errors, and Grader rationales keep the text they carry.
