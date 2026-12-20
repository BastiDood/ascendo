# Ascendo MCP Server

Install `@ascendo/mcp` alongside `@ascendo/cli`. Configure the MCP host to start `asc mcp` in the project directory.

One process serves one connection. The SDK selects the protocol revision from the opening exchange. The server identifies itself as `ascendo` with the version of `@ascendo/mcp`. Tool discovery requires no Suite. Each Tool loads its Runner operation on demand.

Standard input and standard output carry MCP messages. Diagnostics go to standard error. Closing standard input ends the connection.

## Tools

The working directory is the project root for the lifetime of the server. Relative paths resolve from that root. The `suite` directory defaults to `evals`. The `marketplace` directory defaults to the project root and can contain a single Plugin.

| Tool              | Inputs                                            | Result                                                                                                                                                                                                                    |
| ----------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `list_cases`      | Optional `suite`, `marketplace`, and `globs`      | Pending Case IDs in Suite order. Omit `globs` to inspect the entire Suite.                                                                                                                                                |
| `clean_artifacts` | Optional `suite`, `marketplace`, and `aggressive` | Deleted Session count, byte count, and cleared directories. Pins survive cleanup. Aggressive cleanup keeps only the Generations and plans reusable by a full Invocation of the entire Suite.                              |
| `sync_suite`      | Optional `suite`                                  | Generated type declaration path and counts of Fake Servers and Tools.                                                                                                                                                     |
| `list_pins`       | `harness`                                         | Retained Pins in chronological order. Each entry identifies the report, its start time, and whether it is current.                                                                                                        |
| `set_pin`         | `harness` and optional `id`                       | Selected report ID, start time, selection path, and Harness versions. Supply a unique report ID prefix to select a retained Pin or promote an eligible local report. Omit it to promote the latest eligible local report. |

Only allow `list_cases` and `clean_artifacts` to load trusted Suites. Each call executes Suite code in a fresh worker. A worker isolates module state but does not restrict access to the machine. Cleanup affects the entire project even when the Suite directory is overridden.

Successful calls return structured data and a text summary. Invalid arguments and Runner failures produce Tool errors. An unknown Tool produces a protocol error.
