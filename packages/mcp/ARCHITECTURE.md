# Ascendo MCP Server

Install `@ascendo/mcp` alongside `@ascendo/cli`. Configure the MCP host to start `asc mcp` in the project directory.

One process serves one connection. The SDK selects the protocol revision from the opening exchange. The server identifies itself as `ascendo` with the version of `@ascendo/mcp`. Tool discovery requires no Suite. Each Tool loads its Runner operation on demand.

Standard input and standard output carry MCP messages. Diagnostics go to standard error. Closing standard input ends the connection.

## Tools

The working directory is the project root for the lifetime of the server. Relative paths resolve from that root. The `suite` directory defaults to `evals`. The `marketplace` directory defaults to the project root and can contain a single Plugin.

| Tool              | Inputs                                                             | Result                                                                                                                                                                                                                    |
| ----------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `list_cases`      | Optional `suite`, `marketplace`, and `globs`                       | Pending Case IDs in Suite order. Omit `globs` to inspect the entire Suite.                                                                                                                                                |
| `run_suite`       | `mode` and optional `suite`, `marketplace`, `globs`, and `refresh` | A Task for one Invocation. The completed result identifies the local JSON report for each Harness.                                                                                                                        |
| `clean_artifacts` | Optional `suite`, `marketplace`, and `aggressive`                  | Deleted Session count, byte count, and cleared directories. Pins survive cleanup. Aggressive cleanup keeps only the Generations and plans reusable by a `full` Invocation of the entire Suite.                            |
| `sync_suite`      | Optional `suite`                                                   | Generated type declaration path and counts of Fake Servers and Tools.                                                                                                                                                     |
| `list_pins`       | `harness`                                                          | Retained Pins in chronological order. Each entry identifies the report, its start time, and whether it is current.                                                                                                        |
| `set_pin`         | `harness` and optional `id`                                        | Selected report ID, start time, selection path, and Harness versions. Supply a unique report ID prefix to select a retained Pin or promote an eligible local report. Omit it to promote the latest eligible local report. |
| `open_report`     | Optional `harness`, `id`, and `section`                            | One local report per Harness for the Report App. Offered only with HTML rendering. See the Report App below.                                                                                                              |

Only allow `list_cases`, `run_suite`, and `clean_artifacts` to load trusted Suites. Each call executes Suite code in a fresh worker. A worker isolates module state but does not restrict access to the machine. Cleanup affects the entire project even when the Suite directory is overridden.

Successful calls return structured data and a text summary. Invalid arguments and Runner failures produce Tool errors. An unknown Tool produces a protocol error.

## Report Resources

`resources/list` discovers local JSON reports across Harnesses without loading a Suite. Each report in a completed `run_suite` result includes its local `file` path and a `json` Resource URI. Use `resources/read` with `ascendo://reports/{harness}/{id}.json` to retrieve the report as `application/json`. The ID must be the full 32-character lowercase hexadecimal report ID. The Harness distinguishes reports from the same Invocation.

Discovery uses filenames and omits ambiguous IDs within each Harness. Refresh the list to see new reports. Reading validates the persisted report and returns its original JSON text. A missing, invalid, or ambiguous report returns a Resource not found error.

When the caller supplies an HTML renderer, discovery also includes `ascendo://reports/{harness}/{id}.html`. Each report in the Tool result then carries an `html` URI. Reading it renders a standalone `text/html` document from the validated JSON. No HTML files are required or written.

## Report App

When HTML rendering is available, `run_suite` and `open_report` link to `ui://ascendo/report`. The HTML Reporter supplies the document and stylesheet. The browser mounts the Solid navigation controls. This reusable App carries no report data. The host passes the completed Tool result to the App. The App uses the JSON references to select a Harness and read one section at a time through the host. The App Resource prefers the fullscreen display mode and also supports inline display. The host decides.

Each Tool opens the App at a different level. `run_suite` shows the reports of the new Invocation. `open_report` shows saved reports without starting Sessions. Its arguments narrow the selection.

| Arguments | Selection                                                                                                                                  |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| None      | Each Harness with local reports at its current Pin. Harnesses appear in name order. A Harness without a Pin shows its newest local report. |
| `harness` | The same selection for one Harness.                                                                                                        |
| `id`      | The reports of one Invocation across Harnesses. A unique hexadecimal prefix is enough.                                                     |
| `section` | Combines with the others. The App opens at that section instead of the summary.                                                            |

A current Pin whose local report was cleaned up falls back to the newest local report. The text result names each fallback. `open_report` declares the `global` and `thread` entrypoints. A host that supports them lets the user open the App from its own interface. Such a host calls the Tool without arguments. The Tool is visible to both the model and the App.

The App keeps one state. Host messages and user choices are events that one pure transition turns into the next state. The state is either a message for the user or the reports of the Tool result with the report and section on screen. The components only render the state and send events.

Whenever the state shows a report, the App mirrors that report and section to the host. It saves them as View state when the host supports it. A later render of the same View restores that selection if the Tool result still names the report. Otherwise the App opens the section that the Tool result requests. It also tells the host which report and section the user sees. The host includes that context in the next model turn.

The section Resources use `ascendo://reports/{harness}/{id}/{section}`. The paths are `summary`, `summary/settings`, `verdicts`, and `cases`. Each read renders a static HTML fragment from the validated report. The App localizes its timestamps and cancels superseded reads. Teardown waits for pending reads to settle. A report without comparisons has no Verdicts to display. The standalone HTML and JSON links remain available independently of the App.

## Evaluation Tasks

The server offers `run_suite` on modern connections. Declare the `io.modelcontextprotocol/tasks` extension on each request. Choose `lite` for the first Wave or `full` for all required Waves. Omit `refresh` to reuse unchanged evidence. Set it to `baseline`, `plugin`, or `all` to replace evidence. Harnesses use the server process environment. Sessions can incur usage charges.

Pass the returned `taskId` to `tasks/get`. While the Task is `working`, `statusMessage` shows the latest progress across Harnesses. The total can grow as more Waves start. Polling can skip intermediate updates.

A `completed` Task carries the Tool result. Its `structuredContent.outcome` records the Invocation outcome independently of the Task status. Each entry in `reports` includes the Harness, report ID, local JSON path, enforcement counts, regressions, Pin conflict indicator, and any stop reason. A stopped Harness does not discard another Harness's report. If the Invocation cannot produce a result, the completed Tool result has `isError` set to `true`.

Use `tasks/cancel` to request interruption. A Task in the `working` state becomes `cancelled` immediately. A `completed` Task keeps its result. Active Sessions can take time to stop and release the checkout. Closing the connection also requests interruption. Tasks live in memory for the connection or until their advertised lifetime expires. Persisted reports and Store evidence have independent lifetimes.
