# Ascendo MCP Server

One `asc mcp` process serves one stdio connection rooted at the initial working directory. Closing input requests interruption. Diagnostics stay on standard error. Tool and report discovery need no Suite. A Suite operation gets fresh module state but retains host permissions. Only trusted Suites are safe to run.

## Tools

The working directory is the project root for the lifetime of the server. Relative paths resolve from that root. The `suite` directory defaults to `evals`. The `marketplace` directory defaults to the project root and can contain a single Plugin.

| Tool              | Inputs                                                                                                                                       | Result                                                                                                                                                                                                                    |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `list_cases`      | Optional `suite`, `marketplace`, and `globs`                                                                                                 | Pending Case IDs in Suite order. Omit `globs` to inspect the entire Suite.                                                                                                                                                |
| `run_suite`       | `mode` and optional `suite`, `marketplace`, `globs`, and `refresh`                                                                           | A Task for one Invocation. The completed result identifies the local JSON report for each Harness.                                                                                                                        |
| `clean_artifacts` | `target` with `kind` set to `logs`, `unused`, `superseded`, or `transcripts`. Only `unused` and `superseded` take `suite` and `marketplace`. | Deleted Session count and freed bytes. The Pins stay.                                                                                                                                                                     |
| `sync_suite`      | Optional `suite` and `share`                                                                                                                 | Generated type declaration path and counts of Fake Servers and Tools. `share` chooses which files of the cache to commit. It defaults to `transcripts`.                                                                   |
| `list_pins`       | `harness`                                                                                                                                    | Retained Pins in chronological order. Each entry identifies the report, its start time, and whether it is current.                                                                                                        |
| `set_pin`         | `harness` and optional `id`                                                                                                                  | Selected report ID, start time, selection path, and Harness versions. Supply a unique report ID prefix to select a retained Pin or promote an eligible local report. Omit it to promote the latest eligible local report. |
| `open_report`     | `harness` and optional `id`                                                                                                                  | The page of one local report for the Report App. Offered only with HTML rendering.                                                                                                                                        |

A `suite` override cannot narrow cleanup to one Suite. `list_cases`, `run_suite`, and cleanup of `unused` or `superseded` can execute Suite code. During evaluation, listing, cleanup, and Pin selection fail immediately if they need exclusive access. Unknown Tools produce protocol errors. Invalid arguments and operation failures produce Tool errors.

## Report Resources

`resources/list` discovers local JSON reports across Harnesses without loading a Suite. Each report in a completed `run_suite` result includes its local `file` path and a `json` Resource URI. Use `resources/read` with `ascendo://reports/{harness}/{id}.json` to retrieve the report as `application/json`. The ID must be the full 32-character lowercase hexadecimal report ID. The Harness distinguishes reports from the same Invocation.

Discovery uses filenames and omits ambiguous IDs within each Harness. Refresh the list to see new reports. Reading validates the persisted report and returns its original JSON text. A missing, invalid, or ambiguous report returns a Resource not found error.

When the caller supplies an HTML renderer, discovery also includes `ascendo://reports/{harness}/{id}.html`. Each report in the Tool result then carries an `html` URI. Reading it renders a standalone `text/html` document from the validated JSON. No HTML files are required or written.

## Report App

When HTML rendering is available, `open_report` links to `ui://ascendo/report`. The HTML Reporter embeds the App script and stylesheet directly in one HTML document. The host needs no asset URLs or decoding step. The App Resource carries no report data. It prefers the fullscreen display mode and also supports inline display. The host decides. `run_suite` does not open the App. Its description points the agent to `open_report`.

`open_report` shows one report of the Harness that the call names. An `id` selects a report by its full ID or a unique hexadecimal prefix. Without an `id`, the Tool shows the current Pin of the Harness. A Harness without a Pin shows its newest local report. A current Pin whose local report was cleaned up also falls back to the newest local report. The text result names the fallback.

The Tool result carries the saved report in `_meta` under `ascendo/report`. The host passes the full report to the App and leaves it out of the model context. The structured content identifies the report and its JSON and HTML Resources. The App validates the report before rendering it. The shared page layout travels in the App Resource so each result needs only the data. A host may restrict Resource reads by an App. Opening a report requires no follow-up request.

## Evaluation Tasks

`run_suite` requires a modern connection and the `io.modelcontextprotocol/tasks` extension. The `refresh` choices are `baseline`, `plugin`, and `all`. Without one the Invocation reuses eligible work. An Invocation can incur model charges.

Task completion means a result is available. The evaluation can still fail. `tasks/get` takes the `taskId`. Its `statusMessage` summarizes progress across Harnesses. Totals can grow and polling can miss updates. `structuredContent.outcome` and `reports` preserve independent Harness results including enforcement, regressions, conflicts, and stops. A completed Task without an Invocation result carries `isError: true`.

`tasks/cancel` immediately cancels a working Task. Active Sessions can still hold the checkout during cleanup. A completed Task keeps its result. Task state expires with the connection or advertised lifetime. Stored Sessions and reports survive both.
