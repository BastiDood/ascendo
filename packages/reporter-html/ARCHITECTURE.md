# HTML Reports

The same saved report must work as a local page, a standalone document, or content inside an existing viewer. Local and standalone documents contain the complete server-rendered page. The MCP App compiles the same page for the browser so a viewer can replace reports without inserting HTML from a Tool result. Reading a report requires no development server.

## Portability

Pages on disk link relatively to one script and one stylesheet in `.ascendo/+local/+html/+assets/`. The content hash in each filename keeps older pages working after an upgrade. The directory travels as a unit. A standalone document embeds the same two assets so it can travel alone.

Browsers can block relative module imports on `file:` URLs. A single classic script lets a User open any saved page directly from disk. Reports without Reliability charts also load the chart code. Only the charts present on the page acquire pointer bindings. This keeps one copy of Solid across reports and removes any dependency on script load order.

A saved document hydrates only timestamps and the interactive readings of each Role. Solid pairs each island with its own inputs. A timestamp needs one instant. Readings need the rates and the horizontal domain. The rest of the page stays static so the browser needs neither the full report nor the code that builds the tables and plots.

The static page shows the UTC instant as an ISO 8601 string. The trailing `Z` identifies UTC even without scripts. The browser formats the instant in the reader's locale and time zone after hydration. Filenames and saved markup use whole seconds. The persisted timestamp keeps full precision.

The MCP App renders timestamps in local time on the first render. Its shell needs no hydration script. Replacing a report releases its components and pointer bindings. Only the server needs `Temporal` so the App and saved documents also work in viewers that lack it.

## Reading the Report

Severity determines the order of Cases within a Role. Case ID breaks ties. Errors, failed requirements, and Blocked Plugin Runs take precedence over uncertain outcomes and descriptive warnings. A Saturated Target alone sorts below an unflagged Case. Missing data, Unavailable Evidence, and a measured zero require distinct marks even without color.

Each Role sizes and scrolls its own table. A Canary with many Graders cannot take space from Targets. Columns fit their headings and values. The Case column keeps each Case ID beside its Conversation preview. The Baseline to Plugin meter takes the spare width down to a common minimum so every row within a Role uses the same scale. Run and Grader marks wrap inside their previews. Desktop tables keep Grader names and metric pairs on one line. A wider table scrolls horizontally within its popover. Narrow views can stack fields and wrap long identifiers.

A summary must lead back to the Attempts that support it. The requirements of a Grader share one Evidence cell beside its name. This keeps names aligned across Graders even when their Attempts have different outcomes. Grader Requirements and Grader Comparisons share the width of the wider table so the User can scan both Result columns along the same edge. The Grader column takes the spare width so the other columns stay compact. A narrow view can switch Conditions without losing individual grades, Votes, or reasons. A Conversation timeline ends at the blocking reply. An interruption supplies no reliable position. A maximum Drop is displayed as a negative minimum Change so the observed and required values have the same direction. Only Graders with both Conditions in both reports support a comparison of Plugin Effects.

The space available to the Role determines whether a Conversation can show both Conditions and whether diagnostics can show headings across a table. A viewer can give the report only part of a wide window. Each Condition in a Conversation shares one column across messages. Columns fit their contents until a message has an explanation. Then the Conditions divide the space after the message names equally so the User can compare reasons side by side. Long names wrap so one Trigger cannot push the other Condition out of view.

Each Conversation preview summarizes the Attempts of one Condition per line. The line connects every message in the Conversation. Circles show earlier messages. An empty outline marks a message that no Attempt is known to have sent. A Blocked Run can count as zero in a summary but has no final cell in the expanded timeline. The final square shows the lowest score among Attempts that reached the Case on the same scale as the expanded cells. A Session error at the Case takes precedence over a pass.

An absent value leaves its cell empty. A measured zero remains visible. A range shows both bounds separately. An Unresolved comparison keeps its Result even when it has no observed Change. On narrow screens both Grader metrics place their Change below the values so the two pairs stay aligned.

## Reliability by Condition

A Role shows a Condition only when every Case has at least two Counted Runs in that Condition. Missing Cases can make the aggregate describe a different set of Cases from the other Condition. Their available Runs still appear in the individual Case Evidence.

Both panels use the same `k` axis. Compare Conditions at the same `k` where both have a measurement. Any Pass and All Pass reduce to the same single-Run pass rate at `k = 1`. Starting at `k = 2`, the difference measures the chance that some Runs pass and some fail.

## Changes by Case

The chart compares Plugin minus Baseline. Vertical position measures mean score. Horizontal position measures mean cost, tokens, duration, or turns per Attempt. Each resource total covers all agent messages of a Completed or Blocked Run. A missing component excludes the Run from that measure. Mixing partial totals with whole Runs would understate resource use. Round mean cost to cents and duration to milliseconds before subtraction so the Change agrees with the displayed means.

## Compilation

Development compiles the current server components and browser assets together for each fresh Invocation. Publication embeds matching assets with the compiled renderer. An installed reporter therefore needs no compiler, source components, DOM types, or development hooks. Runtime dependencies of shared components still belong to the reporter.
