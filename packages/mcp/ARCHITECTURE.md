# Ascendo MCP Server

Install `@ascendo/mcp` alongside `@ascendo/cli`. Configure the MCP host to start `asc mcp` in the project directory.

One process serves one connection. The SDK selects the protocol revision from the opening exchange. The server identifies itself as `ascendo` with the version of `@ascendo/mcp`. Tool discovery requires no Suite. Each Tool loads its Runner operation on demand.

Standard input and standard output carry MCP messages. Diagnostics go to standard error. Closing standard input ends the connection.

## Tools

The working directory is the project root for the lifetime of the server. Relative paths resolve from that root. The `suite` directory defaults to `evals`. The `marketplace` directory defaults to the project root and can contain a single Plugin.

| Tool              | Inputs                                                                                                                                 | Result                                                                                                                                                                                                                    |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `list_cases`      | Optional `suite`, `marketplace`, and `globs`                                                                                           | Pending Case IDs in Suite order. Omit `globs` to inspect the entire Suite.                                                                                                                                                |
| `run_suite`       | `mode` and optional `suite`, `marketplace`, `globs`, and `refresh`                                                                     | A Task for one Invocation. The completed result identifies the local JSON report for each Harness.                                                                                                                        |
| `clean_artifacts` | `target` with `kind`: `logs`, `unused`, `superseded`, or `transcripts`. Only `unused` and `superseded` take `suite` and `marketplace`. | Deleted Session count and freed bytes. The Pins stay.                                                                                                                                                                     |
| `sync_suite`      | Optional `suite` and `share`                                                                                                           | Generated type declaration path and counts of Fake Servers and Tools. `share` chooses which files of the cache to commit. It defaults to `transcripts`.                                                                   |
| `list_pins`       | `harness`                                                                                                                              | Retained Pins in chronological order. Each entry identifies the report, its start time, and whether it is current.                                                                                                        |
| `set_pin`         | `harness` and optional `id`                                                                                                            | Selected report ID, start time, selection path, and Harness versions. Supply a unique report ID prefix to select a retained Pin or promote an eligible local report. Omit it to promote the latest eligible local report. |
| `open_report`     | `harness` and optional `id`                                                                                                            | The page of one local report for the Report App. Offered only with HTML rendering. See the Report App below.                                                                                                              |

Allow `list_cases`, `run_suite`, and `clean_artifacts` only for Suites that you trust. The first two run Suite code in a fresh worker. So does `clean_artifacts` with `unused` or `superseded`. A worker isolates module state but does not restrict access to the machine. Cleanup affects the entire project even when the Suite directory is overridden.

`run_suite` holds the checkout while it runs. `list_cases`, `clean_artifacts`, and `set_pin` fail at once then.

Successful calls return structured data and a text summary. Invalid arguments and Runner failures produce Tool errors. An unknown Tool produces a protocol error.

## Report Resources

`resources/list` discovers local JSON reports across Harnesses without loading a Suite. Each report in a completed `run_suite` result includes its local `file` path and a `json` Resource URI. Use `resources/read` with `ascendo://reports/{harness}/{id}.json` to retrieve the report as `application/json`. The ID must be the full 32-character lowercase hexadecimal report ID. The Harness distinguishes reports from the same Invocation.

Discovery uses filenames and omits ambiguous IDs within each Harness. Refresh the list to see new reports. Reading validates the persisted report and returns its original JSON text. A missing, invalid, or ambiguous report returns a Resource not found error.

When the caller supplies an HTML renderer, discovery also includes `ascendo://reports/{harness}/{id}.html`. Each report in the Tool result then carries an `html` URI. Reading it renders a standalone `text/html` document from the validated JSON. No HTML files are required or written.

## Report App

When HTML rendering is available, `open_report` links to `ui://ascendo/report`. The HTML Reporter supplies the document and stylesheet of this App. The App Resource carries no report data. It prefers the fullscreen display mode and also supports inline display. The host decides. `run_suite` does not open the App. Its description points the agent to `open_report`.

`open_report` shows one report of the Harness that the call names. An `id` selects a report by its full ID or a unique hexadecimal prefix. Without an `id`, the Tool shows the current Pin of the Harness. A Harness without a Pin shows its newest local report. A current Pin whose local report was cleaned up also falls back to the newest local report. The text result names the fallback.

The Tool result carries the markup of the whole report page in its `_meta` under `ascendo/page`. The host passes `_meta` to the App and leaves it out of the model context. The structured content identifies the report and its JSON and HTML Resources. The App shows the page as the standalone HTML report shows it and localizes its timestamps. It reads no Resources. A host may let an App read only the Resources that the Tools of the server declare.

The App keeps one state. Each host message is an event that one pure function turns into that state. The state is either a message for the user or the report on screen. A failed Tool call shows its error text in the colors of the report.

## Evaluation Tasks

The server offers `run_suite` on modern connections. Declare the `io.modelcontextprotocol/tasks` extension on each request. Choose `lite` for at most 3 Attempts per Case or `full` for at most `maxRuns`. Both stop at the first Verdict of each Role. Omit `refresh` to reuse unchanged evidence. Set it to `baseline`, `plugin`, or `all` to replace evidence. Harnesses use the server process environment. Sessions can incur usage charges.

Pass the returned `taskId` to `tasks/get`. While the Task is `working`, `statusMessage` shows the latest progress across Harnesses. The total changes when more Runs are planned. Each change updates the message even if no Run finished. Polling can skip intermediate updates.

A `completed` Task carries the Tool result. Its `structuredContent.outcome` records the Invocation outcome independently of the Task status. Each entry in `reports` includes the Harness, report ID, local JSON path, enforcement counts, regressions, Pin conflict indicator, and any stop reason. A stopped Harness does not discard another Harness's report. If the Invocation cannot produce a result, the completed Tool result has `isError` set to `true`.

Use `tasks/cancel` to request interruption. A Task in the `working` state becomes `cancelled` immediately. A `completed` Task keeps its result. Active Sessions can take time to stop and release the checkout. Closing the connection also requests interruption. Tasks live in memory for the connection or until their advertised lifetime expires. Persisted reports and Store evidence have independent lifetimes.
