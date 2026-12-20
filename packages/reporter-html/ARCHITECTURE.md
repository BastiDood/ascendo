# HTML Reporter

This package renders a report as a static HTML page with interactive islands. It consumes the [reporter contract](../reporter/ARCHITECTURE.md). It shows every fact that each reporter must show. It also lists `votes`, the power, the First Wave, `maxRuns`, and the target in its settings. It shows each entry of the Plugins of the report inputs as one row of its digests. The CLI uses it when the project installs it.

The HTML reporter accepts completed reports and the output directory from the caller. It writes each page from the saved data without executing the Suite or consulting the Store.

## Section Rendering

The renderer accepts a report and a section path. The paths are `summary` for the header and totals, `summary/settings` for the settings panel, `verdicts` for the comparisons, and `cases` for the Case list. Each view uses the same components as the full page. A report without comparisons omits the Verdicts section.

- A fragment contains only the markup of the selected section. The host supplies the stylesheet. Timestamps stay in UTC. The fragment contains no hydration scripts or island markers.
- A document shows the whole report by default. It can also show one section in its own page. Both forms load the stylesheet and hydrate the islands.

## Assets

The pages of one reporter version share one script and one stylesheet in `.ascendo/local/html/assets/`:

- Each name carries the hash of its contents, such as `report-{hash}.js`. A page of another version thus never loads them.
- Each page links them by a relative path. `.ascendo/local/html/` therefore stays portable as a whole. A single page without the directory does not.
- The script is a classic script. A page that the browser opens from the file system cannot load a module script.
- The script contains the browser tree. Tailwind takes the classes of the stylesheet from that tree and from `@ascendo/ui`.
- The renderer exposes the text assets by filename. The writer copies each asset and supplies a directory URL ending in `/`. The renderer appends the script and stylesheet names to that base. Use `./` for assets beside the page.

## Page Structure

The package has two trees. The browser tree holds everything that the browser script bundles and every component whose classes the stylesheet needs. The server entry is the only module outside it. It renders the page component of the browser tree into the document.

The sticky header keeps the report ID, Harness, and totals in view. The Harness pill opens the start time and settings. The usage breakdown includes the token total when all Sessions use one Harness. The Verdicts and Cases follow the header. Each section owns its folder in the browser tree. A shared folder holds the vocabulary of the report that several sections use. The components and their theme come from `@ascendo/ui`.

- The Cases pill opens Plugin counts by Role. The Runs pill opens counts by Condition. Finished Runs include errored Runs. Grader Requirements Failed and Unresolved Evidence each have a pill in the header when present. Each pill counts findings and opens a popover that names the affected Cases. Each finding names the Grader and affected evidence. A Case with no completed Plugin Run appears even without a requirement. Case diagnostics show failed and unresolved requirements. Each requirement identifies its source and policy.
- The Roots column counts distinct first Recordings per Condition when any counted Case continues a Turn. Its branch icon opens the count of continued Cases. When Cases share a first Turn, the icon warns and the popover shows the number of distinct starts and the largest number of Cases with a common ancestor Turn. Each standalone Case contributes one start. The interval key explains how shared history affects the Verdict. When all counted Cases share one first Turn, the popover explains why the Verdict stays inconclusive. The Wave guidance distinguishes the spread used for planning from the Verdict interval.
- The Verdicts are one table with a header for each comparison: the Baseline Condition against the Plugin Condition, then each Condition against the Pin. Each Role has a line under each header.
- The Cases disclose from the Role down. A Role opens into its pass@k and pass^k and the shift of the score and the cost of each of its Cases, then its Cases. Each Case compares Mean Score, mean cost, and pass counts from Baseline to Plugin. The Run strips, Grader dots, and Trigger counts open anchored popovers without moving the Case rows. The Runs popover groups individual scores by Condition and Grader. Errored Attempts retain their grades and error marks. Their grades do not contribute to the means or pass rates. An underlined score opens its Votes or rationale. A folded Role still shows its pass^k at the deepest k that both Conditions reached.
- Grader Comparisons lists configured Baseline and Pin requirements for each Case and Grader. Each row names the metric and comparison direction. Observed Change shows the two values and their signed difference. Required Change shows the minimum signed difference. A maximum Drop becomes a negative minimum. Hovering reveals the policy and exact fraction. Unresolved entries show the reason. A red Unattainable result marks a requirement that even a perfect Plugin cannot meet. Hovering over the badge reveals the best possible Change. Screen readers announce the same explanation. The diagnostic and Graders buttons open the same panel for comparisons.
- Each Role orders its Cases by the highest severity present and then by Case ID. Each Case ID takes the color of its first diagnostic. Red failed Grader requirements and Run errors appear first. Orange Unresolved Evidence and Lost Majority follow. Amber Pass Rate Drops and Unexpected Triggers come next. Cases without findings keep their default text color. Only Cases whose sole finding is a gray Saturated Target sort below them. The Legend uses the same severity order. The Diagnostics column precedes the Case ID when the report has findings. An amber alert marks an Unexpected Trigger. A descriptive Pass Rate Drop and an Unexpected Trigger are warnings. Neither changes a Verdict or the exit code. Red error counts show errored Runs over finished Runs. The gauge of a Saturated Target reveals its Baseline Mean Score on hover. The other diagnostics open popovers for their evidence. The Cache column follows Triggers. Its blue and violet pills indicate reuse and reruns. Tables omit columns that have no data.
- Expected and unexpected Trigger counts each open a separate table for the current Plugin Runs and the matched Plugin Runs of the Pin. It shows how often each Trigger fired and the mean scores when it fired or was skipped.
- Each dot names the Grader and its current Plugin mean score on hover. The upper strip shows Baseline Attempts. The lower strip shows Plugin Attempts. An outlined dot indicates no completed Plugin Runs. Only Graders with both Conditions in both reports appear in Changes Since Pin. The switch appears when at least one Grader qualifies. This Run shows one row per Grader. Mean Score and Pass Rate each show two values separated by an arrow and a signed change badge. Pass Rate shows passes over completed Runs for each Condition. This Run compares Baseline to Plugin. The Changes Since Pin view shows one row per Grader. It compares the pinned Plugin Effect to the current one by default. The User can select Baseline or Plugin to compare that Condition across all Graders. Each signed badge subtracts the left value from the right. A neutral badge marks zero at the displayed precision. Missing observations leave empty cells. A single observation appears in gray. A hover identifies its source.
- `@ascendo/ui` names the class sets that many elements repeat, such as a badge, its tones, the tone of each Verdict, and the popover panel. Each element then carries one short class. The tones read theme tokens. Each color thus has one source.

## Islands

Each page is static HTML. Its popovers use the `popover` attribute with CSS anchor positioning. Its sections and Roles fold with `<details>`. Its hover cards are CSS. Only its islands run in the browser:

- The server renders the whole document as JSX without hydration in one line without indentation.
- A registry names each island and pairs its component with a `zod/mini` schema of its props.
- A marker wraps each interactive part with its island name and a unique ID. The marker is `display: contents`. It thus adds no box to the layout. The server writes the props to the hydration registry of Solid under that ID. Seroval serializes them.
- The browser script takes the props of each marker and parses them with the schema of its island. It then hydrates the marker with the component, the props, and the ID. A marker whose island this version lacks stays static.
- The date and time island shows each point in time: the start of the report, the start of the Pin, and the reset of a usage limit. The server knows neither the locale nor the time zone of the reader. It therefore renders UTC. The browser hydrates that markup and then shows the local time with the name of its zone.

## Compilation

Solid compiles the same components for the server and the browser. Both targets emit hydration keys for the islands. The writer receives the renderer and the two browser assets together. It writes only the report directory. It needs no development server.

The package entry loads the renderer on the first nonempty batch of reports. A caller that needs the document or the browser assets directly can import `@ascendo/reporter-html/render`. Both paths share one renderer per module cache. The CLI loads both entries before the Suite runs so that a broken installation fails before a paid Session.

- In the workspace each fresh Invocation builds the browser assets in memory. A Node load hook compiles the server components from the current sources of the reporter and `@ascendo/ui`. Editing either package takes effect on the next Invocation without a watcher.
- At publication the build compiles the server components and embeds the matching browser assets in the package. The installed reporter renders the supplied report at runtime. It loads no compiler and registers no Node hook.
- The build takes the UI components from source. The reporter declares the runtime imports of those components directly. Its public declarations require no component sources or DOM types.
