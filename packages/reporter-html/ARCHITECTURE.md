# HTML Reporter

This package renders a report as a static HTML page with local timestamps. It consumes the contract of `@ascendo/reporter`. It also lists `votes` and `maxRuns` in its settings. It shows each entry of the Plugins of the report inputs as one row of its digests. The CLI uses it when the project installs it.

The HTML reporter accepts completed reports and the output directory from the caller. It writes each page from the saved data without executing the Suite or consulting the Store.

## Page Rendering

The renderer turns a report into one of these forms. Each form shows the same page.

- A document loads the stylesheet and localizes timestamps. It either links the assets or embeds them.
- A body contains only the markup of the page for an existing document shell. The host supplies the stylesheet. Timestamps show UTC until the host localizes the time elements. The body contains no scripts.

## Assets

A standalone document embeds the compiled stylesheet and script directly. It needs no adjacent files. A report viewer uses the same document layout and stylesheet. The host supplies a script that mounts the viewer in the empty report container.

The pages of one reporter version share one script and one stylesheet in `.ascendo/+local/+html/+assets/`:

- Each name carries the hash of its contents, such as `report-{hash}.js`. A page of another version thus never loads them.
- Each page links them by a relative path. `.ascendo/+local/+html/` therefore stays portable as a whole. A single page without the directory does not.
- The linked script is a classic script so the browser can load it from disk. Standalone pages embed a module script with no external imports.
- Tailwind takes the classes of the stylesheet from the report components and from `@ascendo/ui`.
- The renderer exposes the compiled stylesheet directly and both text assets by filename. The writer copies each asset and supplies a directory URL ending in `/`. The renderer appends the script and stylesheet names to that base. Use `./` for assets beside the page.

## Page Structure

The server renders the page from these components. The stylesheet covers these components and the shared components of `@ascendo/ui`.

The sticky header keeps the report ID, Harness, and totals in view. The Harness pill opens the start time, Runtime, and settings of each role. The usage breakdown includes the token total when all Sessions use one Harness. The Verdicts and the Cases follow the header. The header also shows a stopped Harness, the Version Mismatches, and the globs of a subset.

A banner below the header limits what the report shows. Its color gives the severity. Each one says what happened and what to do next.

- **Red.** A Run errored or an error stopped the Invocation. The User has to fix something.
- **Amber.** An interrupt or a usage limit stopped the Invocation. The report is incomplete.
- **Blue.** Some Runs have a Version Mismatch. Their results still count.

- The Cases pill opens Plugin counts by Role. The Runs pill opens counts by Condition. Finished Runs include errored Runs. Grader Requirements Failed and Unresolved Evidence each have a pill in the header when present. Each pill counts findings and opens a popover that names the affected Cases. Each finding names the Grader and requirement when present. A Case with no Counted Plugin Run appears even without a requirement. Case diagnostics show failed and unresolved requirements. Each requirement identifies its source and policy.
- The header of each Role gives the number of its Cases. The popover of a Verdict gives the number of Attempts that it used and the Cases that it leaves out. A badge says whether the Role is decided. It is amber when the Role reached the limit of its Mode without a Verdict. Hovering over a figure explains it.
- The Verdicts are one table with a header for each comparison: the Baseline Condition against the Plugin Condition, then each Condition against the Pin. Each Role has a line under each header.
- The Cases disclose from the Role down. A Role opens into its pass@k and pass^k, a chart of changes by Case, and its Cases. Each Case compares Mean Score, mean cost, and pass counts from Baseline to Plugin. The Run strips, Grader dots, and Trigger counts open anchored popovers without moving the Case rows. The Attempts popover groups individual scores by Condition and Grader. Errored Attempts retain their grades and error marks. Their grades do not contribute to the means or pass rates. An underlined score opens its Votes or rationale. A gray square with a horizontal stroke marks unavailable check Evidence in the Run strip, the check's grade, and the legend. An unavailable grade opens its rationale. An Attempt with a Pessimization and one with a Disclosure each have an icon. A folded Role still shows its pass^k at the deepest k that both Conditions reached.
- Each Case adapts to the width of the list. Narrow rows put the Cache pill beside the Case ID. The pill opens the reason that the Plugin Condition reused its Attempts or ran again. The Attempts panel shows the reason for both Conditions. The Attempts and Graders panels adapt to their own widths. A narrow panel shows one column per Attempt within each Condition. A narrow Grader comparison puts the name above its metrics. The same controls open the underlying evidence at every width.
- Grader Requirements lists `minPassRate`, `maxFailureRate`, and `minResolutionRate` with their thresholds, possible rates over all Attempts, Evidence, and decisions. It separates confirmed failures, Unavailable checks, and other incomplete Attempts. Grader Comparisons lists configured Baseline and Pin requirements for each Case and Grader. Each row names the metric and comparison direction. Observed Change shows the signed difference or possible range. Required Change shows the minimum signed difference. A maximum Drop becomes a negative minimum. Hovering reveals the policy and exact fraction. Unresolved entries show the reason. A red Unattainable result marks a requirement that even a perfect Plugin cannot meet. Hovering over the badge reveals the best possible Change. Screen readers announce the same explanation. Both tables appear only under Diagnostics. A failure or Unresolved Evidence pill opens the panel. A neutral checklist opens it when neither applies. Evidence icons precede the Grader name. Each Grader shares them across requirements. Only outcomes with Evidence appear. Each icon opens a panel headed by the outcome. Numbered badges identify the Plugin Attempts behind each score, rationale, Vote, or Run status.
- Each Role orders its Cases by the highest severity present and then by Case ID. Each Case ID takes the color of its first diagnostic. Red failed Grader requirements, Blocked Plugin Runs, and Run errors appear first. Orange Unresolved Evidence and Repeated Drops follow. Amber Score Drops and Unexpected Triggers come next. Cases without findings keep their default text color. Only Cases whose sole finding is a gray Saturated Target sort below them. The Legend uses the same severity order. The Diagnostics column precedes the Case ID when the report has findings or Grader requirements. An amber alert marks an Unexpected Trigger. A Score Drop and an Unexpected Trigger are warnings. Neither changes a Verdict or the exit code. Red error counts show errored Runs over finished Runs. The gauge of a Saturated Target gives its Run counts in both Conditions and the advice to set `role: canary`. An error count shows its text on hover. The other diagnostics open a popover. The Cache column follows Triggers. Its blue and violet pills indicate reuse and reruns. Tables omit columns that have no data.
- Expected and unexpected Trigger counts each open a separate table for the current Plugin Runs and the matched Plugin Runs of the Pin. It shows how often each Trigger fired and the mean scores when it fired or was skipped.
- Each dot names the Grader and its current Plugin mean score on hover. The upper strip shows Baseline Attempts. The lower strip shows Plugin Attempts. An outlined dot indicates no Counted Plugin Runs. The Unavailable mark replaces the dot when every Counted Plugin Run lacks that check's Evidence. Only Graders with both Conditions in both reports appear in Changes Since Pin. The switch appears when at least one Grader qualifies. This Run shows one row per Grader. Mean Score and Pass Rate each show two values separated by an arrow and a signed change badge. Pass Rate shows passes over Counted Runs for each Condition. When checks are Unavailable the fractions count confirmed passes. The Unavailable mark replaces the signed change badge. It opens the possible Pass Rate range for each sample and the change in confirmed Pass Rates. This Run compares Baseline to Plugin. The Changes Since Pin view shows one row per Grader. It compares the pinned Plugin Effect to the current one by default. The User can select Baseline or Plugin to compare that Condition across all Graders. Each signed badge subtracts the left value from the right. A neutral badge marks zero at the displayed precision. Missing observations leave empty cells. A single observation appears in gray. A hover identifies its source.
- Grader Comparisons keeps two decimal places for the observed and the required change. Every other rate uses the common rule of percentages.

## Changes by Case

Each dot compares the Plugin Condition to the Baseline Condition. Up means a higher Mean Score. Right means higher cost, more tokens, longer duration, or more turns per Attempt. Each Role offers the measures that at least one Case reports in both Conditions alongside Mean Score. The first available measure opens by default in the order Cost, Tokens, Duration, and Turns. A single measure needs no selector.

Each measure averages the totals of completed and Blocked Runs. A total covers every message of the Run. Tokens include input, cache reads, cache writes, and output across all models of the agent Sessions. The card of a dot shows the change in each token category per Attempt. A missing value in any message leaves the Run out of that measure. The chart rounds mean cost to cents and mean duration to milliseconds before subtraction.

## Timestamps

The server renders the start of the report, the start of the Pin, and the reset of a usage limit as time elements. The `datetime` attribute and HTML filename use whole seconds. The saved JSON retains the full timestamp. The text shows UTC when scripts are disabled or the browser lacks Temporal. The deferred browser script replaces that text with the local date and time of the reader without a zone label. A host can apply the same localization to the time elements of each inserted fragment through `@ascendo/reporter-html/browser`.

## Compilation

Solid compiles the components for the server only. The writer receives the renderer and the two browser assets together. It writes only the report directory. It needs no development server.

The package entry loads the renderer on the first nonempty batch of reports. A caller that needs the document or the browser assets directly can import `@ascendo/reporter-html/render`. Both paths share one renderer per module cache. The CLI loads both entries before the Suite runs so that a broken installation fails before a paid Session.

- In the workspace each fresh Invocation builds the browser assets in memory. A Node load hook compiles the server components from the current sources of the reporter and `@ascendo/ui`. Editing either package takes effect on the next Invocation without a watcher.
- At publication the build compiles the server components and embeds the matching browser assets in the package. The installed reporter renders the supplied report at runtime. It loads no compiler and registers no Node hook.
- The build takes the UI components from source. The reporter declares the runtime imports of those components directly. Its public declarations require no component sources or DOM types.

## Conversations

A Case with `after` has a small timeline beside its ID. It shows one line for each Condition with a dot for each earlier message. A dot takes the color of the worst result of any Attempt. The timeline opens a panel with a line of its own for each Attempt. The line runs from the first message down to the score of the Case. It stops at the message that ended the Attempt.

The mark of a message tells whether its reply passed the Blocking Graders, failed one, had none, or errored. A stopped Attempt shows a pause at the first message only. The report does not know how far it got. Beside the lines stand the Blocking Graders and the Triggers of the message. A failed Grader and an errored Session give their reason with the numbers of the Attempts. Attempts with the same reason share it.

A wide panel shows both Conditions side by side. A narrow one shows one Condition and switches between them with tabs. It opens on the Plugin.

The cost, the time, and the warnings of an Attempt cover all its messages. Its Triggers cover only the message of the Case. A Blocked Run has a mark of its own in the Run strip, the Score column, and the Legend.
