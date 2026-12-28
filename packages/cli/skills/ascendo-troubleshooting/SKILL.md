---
name: ascendo-troubleshooting
description: Ascendo error messages, credentials, and environment requirements. Use when an Ascendo MCP tool or `asc` command fails, stops early, or exits with an error before it writes a complete report.
---

# Troubleshooting

Load `Skill(ascendo-glossary)` for the terms and the file contract.

If `asc mcp` fails to start, check standard error and the installation of `@ascendo/mcp` alongside `@ascendo/cli`. Check the project directory and the environment of the server process. If the host cannot start Tasks, use `asc run` for evaluation. If a Task already started, check its status and saved reports before retrying. A retry can incur charges.

When `asc` fails, it prints the problem along with its causes and exits with 1. A fixable problem names the file, Case, tool, Grader, or Judge at fault. Ascendo validates the whole Suite before the agent starts. Mistakes caught by that validation cost nothing. Fix what the message names and run again. Finished Runs stay stored. The next run repeats only what the error cut off.

Logs and transcripts can hold private data. Follow `Skill(ascendo-privacy-check)` before you quote one to anyone else.

## Credentials

Each Agent Runtime reads its credential from the environment `asc` runs in:

| Agent Runtime | Variable                                                                          |
| ------------- | --------------------------------------------------------------------------------- |
| `claude`      | Either `ANTHROPIC_API_KEY` or `CLAUDE_CODE_OAUTH_TOKEN` from `claude setup-token` |
| `codex`       | `CODEX_API_KEY` with an OpenAI API key                                            |

`asc` does not load `.env` files. Most tools that start `asc` accept an `--env-file` flag. Pass it the file with the variable.

## Common Failures

| Symptom                                                                      | Cause and Fix                                                                                                                                                                                                                             |
| ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ``Set `ANTHROPIC_API_KEY` ...`` or ``Set `CODEX_API_KEY` ...``               | The credential is missing from the environment. See [Credentials](#credentials).                                                                                                                                                          |
| `The temporary directory ... is inside the project.`                         | Set `TEMP` on Windows or `TMPDIR` elsewhere to an existing directory outside the project. Ascendo resolves links and junctions first.                                                                                                     |
| `Another user can write the temporary directory ...`                         | Another user owns the directory or can write to it. Delete the directory if it is yours. Otherwise, set `TMPDIR` to an existing directory that only you can write.                                                                        |
| `... is not a directory.`                                                    | Ascendo cannot find the Suite. Run `asc` from the project root. If the Suite is not in `evals/`, pass `--suite <dir>`.                                                                                                                    |
| ``No case matches `<glob>`.``                                                | The glob matches no Case ID. Put quotes around globs such as `"*/search"` so that the shell does not expand them.                                                                                                                         |
| ``... must therefore set `database` ...``                                    | A `+schema.ts` or a World with rows needs a database adapter. Set `database` in `+config.ts` (e.g., to `DRIZZLE` from `@ascendo/state-drizzle`).                                                                                          |
| ``Plugin `<plugin>` declares the MCP server `<server>`. It has no fake ...`` | Each MCP server in your plugin needs `+servers/<server>/`. Follow `Skill(ascendo-write-case)` to create one.                                                                                                                              |
| ``Plugin `<plugin>` has a command in `<path>`. ...``                         | Ascendo supports no commands. Claude Code has merged them into skills. Move `commands/<name>.md` to `skills/<name>/SKILL.md`. Give it a `description`. Add `disable-model-invocation: true` if only the user may start it on Claude Code. |
| ``... names plugin `<plugin>`. The plugin source does not provide it.``      | `session.plugins` lists a name that the directory does not contain. Check the spelling. If the plugin lives elsewhere, pass `--marketplace <dir>`.                                                                                        |
| ``The harness `<harness>` cannot load plugin `<plugin>`.``                   | That Agent Runtime would interpret one of your plugin files differently than you intended. The cause names it. `Skill(ascendo-glossary)` lists the usual causes per Agent Runtime.                                                        |
| ``Claude Code did not load the plugin `<plugin>`.``                          | Claude Code skipped your plugin. One known cause is a marketplace with a reserved name such as `claude-plugins-official`.                                                                                                                 |
| ``Tool `<server>.<tool>` failed on call `<n>`.``                             | The Tool handler threw an exception. That stops the whole `asc run`. Return `error(...)` for expected failures instead.                                                                                                                   |
| `<n> of <total> runs hit an error.`                                          | An error is never a result. The report has no Verdict and `asc run` exits with 1. Fix the cause in `runs[]`. A Session that reaches `maxTurns` counts too. Run again without `--refresh` to keep every valid reply.                       |
| A Judge error                                                                | A vote crashed or returned no valid verdict. The message names the Judge and the vote. Narrow the rubric or check its settings.                                                                                                           |
| A type error on `Servers`, `World`, or a preset                              | The generated types are missing or out of date. Run `asc sync` or call `ascendo:sync_suite`. Check that `tsconfig.json` includes `.ascendo/+local/+types/**/*.d.ts`.                                                                      |
| ``The `+workspace/` of case `<case>` changed after Ascendo read the suite.`` | Someone edited the starting files of the Case during the run. Finish the edit. Then run the same command again. Finished Runs stay stored.                                                                                                |
| `Another Ascendo command is running in this checkout.`                       | `asc list`, `asc clean`, and `asc pin set` cannot run next to another command. Wait for the other command to finish.                                                                                                                      |
| `The provider dropped the reasoning of the earlier messages.`                | You switched the account since the earlier messages ran. The new account cannot continue them. Run the same command again. Ascendo then starts these Runs at the first message.                                                           |
| `The ... usage limit rejected a session.`                                    | A rate limit stopped that Agent Runtime. The other Agent Runtimes kept running. Run again without `--refresh` after the reset time shown in the report.                                                                                   |

## Environment

- Use Node.js 26.5.0 or later in the 26.x line. The CLI enables `--experimental-import-text` for SQL and Markdown. Tracking imports also requires `Map.prototype.getOrInsertComputed`.
- Keep `.ascendo/` on a local disk. Its file locks do not work on a network file system.
- Check the requirements in the Agent Runtime reference of `Skill(ascendo-glossary)`. If Claude Code cannot find `bwrap`, `socat`, or Git Bash, follow "Shell Environment" in that reference. An MCP host can have a different `PATH` from your terminal.
