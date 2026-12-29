# HTML Reports

The same saved report must work as a local page, a standalone document, or content inside an existing viewer. All three use server-rendered markup. A host can insert the body without executing scripts from it. Reading a report requires no development server.

## Portability

Pages on disk link relatively to content-addressed assets in `.ascendo/+local/+html/+assets/`. An older report must keep its own styles after an upgrade. The directory travels as a unit. A classic script works directly from disk. A standalone document embeds its stylesheet and script so it can travel alone. A viewer supplies its own shell and stylesheet.

Time elements retain UTC when scripts are unavailable. A browser with Temporal can show local time after load or insertion. Filenames and markup use whole seconds. The persisted timestamp keeps full precision.

## Reading the Report

Severity determines the order of Cases within a Role. Case ID breaks ties. Errors, failed requirements, and Blocked Plugin Runs take precedence over uncertain outcomes and descriptive warnings. A Saturated Target alone sorts below an unflagged Case. Missing data, Unavailable Evidence, and a measured zero require distinct marks even without color.

Each Role sizes and scrolls its own table. A Canary with many Graders cannot take space from Targets. Columns fit their headings and values. The Case column keeps each Case ID beside its Conversation preview. The Baseline to Plugin meter takes the spare width down to a common minimum so every row within a Role uses the same scale. Run and Grader marks wrap inside their previews. Desktop tables keep Grader names and metric pairs on one line. A wider table scrolls horizontally within its popover. Narrow views can stack fields and wrap long identifiers.

A summary must lead back to the Attempts that support it. A narrow view can switch Conditions without losing individual grades, Votes, or reasons. A Conversation timeline ends at the blocking reply. An interruption supplies no reliable position. A maximum Drop is displayed as a negative minimum Change so the observed and required values have the same direction. Only Graders with both Conditions in both reports support a comparison of Plugin Effects.

Each Condition in a Conversation shares one column across messages. Reasons use the width of that column. Long names wrap so one Trigger cannot push the other Condition out of view.

An absent value leaves its cell empty. A measured zero remains visible. A range shows both bounds separately. An Unresolved comparison keeps its Result even when it has no observed Change. On narrow screens both Grader metrics place their Change below the values so the two pairs stay aligned.

## Changes by Case

The chart compares Plugin minus Baseline. Vertical position measures mean score. Horizontal position measures mean cost, tokens, duration, or turns per Attempt. Each resource total covers all agent messages of a Completed or Blocked Run. A missing component excludes the Run from that measure. Mixing partial totals with whole Runs would understate resource use. Round mean cost to cents and duration to milliseconds before subtraction so the Change agrees with the displayed means.

## Compilation

Development compiles the current server components and browser assets together for each fresh Invocation. Publication embeds matching assets with the compiled renderer. An installed reporter therefore needs no compiler, source components, DOM types, or development hooks. Runtime dependencies of shared components still belong to the reporter.
