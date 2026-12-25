# HTML Reporter

This package renders a report as a static HTML page with local timestamps. It consumes the contract of `@ascendo/reporter`. It also lists `votes`, the power, the First Wave, `maxRuns`, and the target in its settings. It shows each entry of the Plugins of the report inputs as one row of its digests. The CLI uses it when the project installs it.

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

The sticky header keeps the report ID, Harness, and totals in view. The Harness pill opens the start time, Runtime, and settings of each role. The usage breakdown includes the token total when all Sessions use one Harness. The Verdicts, the Turns, and the Cases follow the header. The header also shows a stopped Harness, the Version Mismatches, and the globs of a subset.

- The Cases pill opens Plugin counts by Role. The Runs pill opens counts by Condition. Finished Runs include errored Runs. Grader Requirements Failed and Unresolved Evidence each have a pill in the header when present. Each pill counts findings and opens a popover that names the affected Cases. Each finding names the Grader and requirement when present. A Case with no completed Plugin Run appears even without a requirement. Case diagnostics show failed and unresolved requirements. Each requirement identifies its source and policy.
- When counted Cases share a first Turn, the header of their Role gives the distinct starts out of the counted Cases. It otherwise gives the number of Cases. The starts turn amber when they rule out the precision target of the Waves at any number of Runs. Hovering over them gives the largest number of Cases with a common first Turn. Each standalone Case contributes one start. The interval key explains how shared history affects the Verdict. The popover of a Verdict draws a bar for the Runs out of the Runs needed and for the distinct starts. The bar of the starts is green when they allow the target and amber when they rule it out. It stays gray in a comparison without Waves. A badge gives the reason that the Waves stopped. It is amber when the Role missed the target. Hovering over a figure explains it.
- The Verdicts are one table with a header for each comparison: the Baseline Condition against the Plugin Condition, then each Condition against the Pin. Each Role has a line under each header.
- The Cases disclose from the Role down. A Role opens into its pass@k and pass^k and the shift of the score and the cost of each of its Cases, then its Cases. Each Case compares Mean Score, mean cost, and pass counts from Baseline to Plugin. The Run strips, Grader dots, and Trigger counts open anchored popovers without moving the Case rows. The Attempts popover groups individual scores by Condition and Grader. Errored Attempts retain their grades and error marks. Their grades do not contribute to the means or pass rates. An underlined score opens its Votes or rationale. A gray square with a horizontal stroke marks unavailable check Evidence in the Run strip, the check's grade, and the legend. An unavailable grade opens its rationale. An Attempt with a Pessimization and one with a Disclosure each have an icon. A folded Role still shows its pass^k at the deepest k that both Conditions reached.
- Each Case adapts to the width of the list. Narrow rows put the Cache pill beside the Case ID. The pill opens the reason that the Plugin Condition reused its Attempts or ran again. The Attempts panel shows the reason for both Conditions. The Attempts and Graders panels adapt to their own widths. A narrow panel shows one column per Attempt within each Condition. A narrow Grader comparison puts the name above its metrics. The same controls open the underlying evidence at every width.
- Grader Requirements lists `minPassRate`, `maxFailureRate`, and `minResolutionRate` with their thresholds, possible rates over planned Runs, Evidence, and decisions. It separates confirmed failures, Unavailable checks, and other incomplete Attempts. Grader Comparisons lists configured Baseline and Pin requirements for each Case and Grader. Each row names the metric and comparison direction. Observed Change shows the signed difference or possible range. Required Change shows the minimum signed difference. A maximum Drop becomes a negative minimum. Hovering reveals the policy and exact fraction. Unresolved entries show the reason. A red Unattainable result marks a requirement that even a perfect Plugin cannot meet. Hovering over the badge reveals the best possible Change. Screen readers announce the same explanation. Both tables appear only under Diagnostics. A failure or Unresolved Evidence pill opens the panel. A neutral checklist opens it when neither applies. Evidence icons precede the Grader name. Each Grader shares them across requirements. Only outcomes with Evidence appear. Each icon opens a panel headed by the outcome. Numbered badges identify the Plugin Attempts behind each score, rationale, Vote, or Run status.
- Each Role orders its Cases by the highest severity present and then by Case ID. Each Case ID takes the color of its first diagnostic. Red failed Grader requirements and Run errors appear first. Orange Unresolved Evidence and Lost Majority follow. Amber Pass Rate Drops and Unexpected Triggers come next. Cases without findings keep their default text color. Only Cases whose sole finding is a gray Saturated Target sort below them. The Legend uses the same severity order. The Diagnostics column precedes the Case ID when the report has findings or Grader requirements. An amber alert marks an Unexpected Trigger. A descriptive Pass Rate Drop and an Unexpected Trigger are warnings. Neither changes a Verdict or the exit code. Red error counts show errored Runs over finished Runs. The gauge of a Saturated Target reveals its Baseline Mean Score on hover. An error count shows its text on hover. The other diagnostics open a popover. The Cache column follows Triggers. Its blue and violet pills indicate reuse and reruns. Tables omit columns that have no data.
- Expected and unexpected Trigger counts each open a separate table for the current Plugin Runs and the matched Plugin Runs of the Pin. It shows how often each Trigger fired and the mean scores when it fired or was skipped.
- Each dot names the Grader and its current Plugin mean score on hover. The upper strip shows Baseline Attempts. The lower strip shows Plugin Attempts. An outlined dot indicates no completed Plugin Runs. The Unavailable mark replaces the dot when every completed Plugin Run lacks that check's Evidence. Only Graders with both Conditions in both reports appear in Changes Since Pin. The switch appears when at least one Grader qualifies. This Run shows one row per Grader. Mean Score and Pass Rate each show two values separated by an arrow and a signed change badge. Pass Rate shows passes over Completed Runs for each Condition. When checks are Unavailable the fractions count confirmed passes. The Unavailable mark replaces the signed change badge. It opens the possible Pass Rate range for each sample and the change in confirmed Pass Rates. This Run compares Baseline to Plugin. The Changes Since Pin view shows one row per Grader. It compares the pinned Plugin Effect to the current one by default. The User can select Baseline or Plugin to compare that Condition across all Graders. Each signed badge subtracts the left value from the right. A neutral badge marks zero at the displayed precision. Missing observations leave empty cells. A single observation appears in gray. A hover identifies its source.
- Grader Comparisons keeps two decimal places for the observed and the required change. Every other rate uses the common rule of percentages.

## Timestamps

The server renders the start of the report, the start of the Pin, and the reset of a usage limit as time elements. The `datetime` attribute and HTML filename use whole seconds. The saved JSON retains the full timestamp. The text shows UTC when scripts are disabled or the browser lacks Temporal. The deferred browser script replaces that text with the local date and time of the reader without a zone label. A host can apply the same localization to the time elements of each inserted fragment through `@ascendo/reporter-html/browser`.

## Compilation

Solid compiles the components for the server only. The writer receives the renderer and the two browser assets together. It writes only the report directory. It needs no development server.

The package entry loads the renderer on the first nonempty batch of reports. A caller that needs the document or the browser assets directly can import `@ascendo/reporter-html/render`. Both paths share one renderer per module cache. The CLI loads both entries before the Suite runs so that a broken installation fails before a paid Session.

- In the workspace each fresh Invocation builds the browser assets in memory. A Node load hook compiles the server components from the current sources of the reporter and `@ascendo/ui`. Editing either package takes effect on the next Invocation without a watcher.
- At publication the build compiles the server components and embeds the matching browser assets in the package. The installed reporter renders the supplied report at runtime. It loads no compiler and registers no Node hook.
- The build takes the UI components from source. The reporter declares the runtime imports of those components directly. Its public declarations require no component sources or DOM types.

## Turns

The Turns section follows the Verdicts when a Case continues a Turn. Each Turn has one row with its assertions, its Triggers, and the Cases that continue it. The rows with a failed, errored, or Unavailable check come first. Those with a missed or an unexpected Trigger follow. Each count opens a popover:

- The Triggers use the same counts and tables as a Case. The denominator is the number of Plugin Recordings. A Turn has no score. Its table therefore has no means. A matching Turn of the Pin adds its own rows.
- The assertions show each check by Condition with its rationale or every Vote. The amber count gives the skipped Cases. It counts each one once across Conditions.

A Case that continues a Turn has a small track beside its ID. The Baseline is above the Plugin. Each mark is a Turn. A cross marks a failed check. The line turns amber after it for the Turns that the Condition skipped. A stop can end the Invocation early. A dashed mark then shows each Turn that the Condition never reached.

The track opens the history of the Case. One line for each Condition runs from the first Turn down to the Runs of the Case. It follows the Recordings that these Runs continued. The mark alone states the result of a Turn. A dot marks a Recording without checks. The Legend and a hover name each mark. The text beside a mark names the checks and every Trigger that fired. No declaration is necessary. A skill has a bolt and an agent has a robot. Both are blue. The other colors stand for results. A failed check gives its rationale or its failing Votes. The line ends in the Run squares of the Case or in an amber mark when the Condition skipped it.

A narrow panel shows the line of one Condition. The name of each Turn takes the color of its mark there. A wide panel shares the name between both Conditions. It keeps the default color. Each tab names a Condition and shows its small track. The User can thus compare both without a switch. The Condition that a failed check stopped is selected first. Otherwise, the Plugin is. The tabs need no script.

A Recording with a Pessimization or a Disclosure has the same icon as an Attempt. A notice below the header names the Roles without a Verdict.
