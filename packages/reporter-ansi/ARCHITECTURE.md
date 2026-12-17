# ANSI Reporter

This package renders a report as terminal lines and renders the progress line of each finished Run. It reads only the report. It shows every fact that each reporter must show. The CLI requires it.

The caller passes the styling. The CLI styles only an output stream that takes color. A pipe and `NO_COLOR` therefore get plain text.

Failure Limits Exceeded and Unresolved Evidence list the Case ID, Grader ID, and affected Plugin Attempts before any drops. Empty lists stay hidden. A red warning triangle marks exceeded limits. The Plugin Misses column shows the count, limit, decision, and incomplete Attempts. It names the file that sets or clears each limit. A bold yellow arrow and the Lost Majority label distinguish those drops from ordinary yellow arrows.

Pass Rate Drops precedes the Roles when any Case lost ground. Each Role separates its estimated detectable effect from the Run count and guidance. The JSON report keeps the Wave stop codes. Plugin Runs groups Trigger diagnostics and errors by Case and source.

Grader Pass Rates follows the Roles. Each row names the Case and Grader. It shows the Baseline and Plugin pass counts. Plugin Effect subtracts the Baseline pass rate from the Plugin pass rate. A Pin row shows the pinned counts and effect for a matched Grader. Change since Pin subtracts the pinned Plugin Effect from the current one. The table omits columns with no observations. It explains each visible comparison above the rows. A dash marks a missing value. Square brackets distinguish changes from absolute values even without color.

Root Recordings gives the count of distinct first Recordings per Condition and the number of counted Cases that continue a Turn. When Cases share a first Turn, the report gives the largest number that share a common ancestor Turn out of all counted Cases. Distinct Starts counts each first Turn once and each standalone Case once. The Verdict interval accounts for shared starts.

Literal backticks delimit commands, flags, settings, globs, paths, and identifiers in the rendered lines. Raw calls, Tool outputs, Session errors, and Grader rationales keep the text they carry.
