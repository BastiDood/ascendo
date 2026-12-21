# ANSI Reporter

This package renders a report as terminal lines and renders the progress line of each finished Run. It consumes the [reporter contract](../reporter/ARCHITECTURE.md). It shows every fact that each reporter must show. The CLI requires it.

The caller passes the styling. The CLI styles only an output stream that takes color. A pipe and `NO_COLOR` therefore get plain text.

Grader Requirements Failed and Unresolved Evidence list the Case ID, Grader ID, and affected evidence before any drops. Empty lists stay hidden. A red warning triangle marks failed requirements. Absolute Plugin failure limits show the miss count, limit, decision, and incomplete Attempts.

Pass Rate Drops precedes the Roles when any Case lost ground. Each Role separates its estimated detectable effect from the Run count and guidance. The JSON report keeps the Wave stop codes. Plugin Runs groups Trigger diagnostics and errors by Case and source.

Grader Comparisons follows Grader Pass Rates. Each row names the Case and Grader. It shows configured requirement policies with their thresholds, signed changes, and decisions. Unresolved entries show the reason. A Plugin Effect requirement beyond the observed ceiling shows Unattainable and the maximum possible Change. Grader Pass Rates follows the Roles. It shows Baseline and Plugin pass counts. Plugin Effect subtracts the Baseline pass rate from the Plugin pass rate. A Pin row shows the pinned counts and effect for a matched Grader. Each value in Changes Since Pin subtracts the pinned Plugin Effect from the current one. The table omits columns with no observations. A dash marks a missing value. Square brackets distinguish changes from absolute values even without color.

Root Recordings gives the count of distinct first Recordings per Condition and the number of counted Cases that continue a Turn. When Cases share a first Turn, the report gives the largest number that share a common ancestor Turn out of all counted Cases. Distinct Starts counts each first Turn once and each standalone Case once. The Verdict interval accounts for shared starts. A single shared start explains why more Runs cannot resolve the Verdict. For shared starts the Wave guidance explains that planning also checks the spread across Cases.

Literal backticks delimit commands, flags, settings, globs, paths, and identifiers in the rendered lines. Raw calls, Tool outputs, Session errors, and Grader rationales keep the text they carry.

## Turn Assertions

The terminal appends Turn Assertions after the other sections. It lists the checks of each Recording and any Cases they block. An incomplete Role shows the available Case means without a Verdict.
