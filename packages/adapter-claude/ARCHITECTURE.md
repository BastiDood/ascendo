# Claude Code Harness

Claude Code loads the Plugin Copy in place. Marketplace entries can change what a Plugin supplies. The Harness must load the marketplace entry together with its Plugin. A standalone Plugin loads directly. Both routes suppress real MCP discovery and wait for installation before the first turn. Claude Code can silently skip a Plugin. An absent Plugin at initialization fails the Invocation so the Plugin Condition cannot silently become the Baseline Condition.

## Settings

The Harness takes optional `model`, `effort`, `thinking`, `maxTurns`, `maxBudgetUsd`, `tools`, `allowedDomains`, and `experimentalEnvScrubbing`. Its `id` defaults to `claude`. A Suite that runs two Claude Harnesses gives each its own `id`.

Agent Sessions default to `claude-sonnet-5-6` with `medium` effort. Votes default to `claude-haiku-5-5` with `low` effort. Without `judge`, the Harness judges its own Runs with the Vote defaults. When a Suite sets `judge` to a Claude Harness, the options of that Harness can override `model`, `effort`, `thinking`, `maxTurns`, and `maxBudgetUsd` for Votes. Votes keep their fixed built-in tools.

With `allowedDomains: null` the `auto` classifier reviews requested hosts on platforms with a shell sandbox.

An agent Session gets the `tools` of the Case whose message it answers in place of the selection of the Harness. Both Conditions use the same selection.

- Omission on the Harness or an explicit `default` leaves the Claude Code defaults in place.
- A list selects exactly those built-ins. An empty list removes them all. `{ except: [WebSearch, WebFetch] }` removes the named tools from the defaults.
- Only canonical built-in names from the Agent SDK catalog are accepted. Discovery rejects MCP names, wildcards, and permission rules. The Harness checks the selection against the tools in the initialization message. Claude Code [lists `Agent` as `Task`](https://code.claude.com/docs/en/agent-sdk/subagents#detect-subagent-invocation). Both names match for selections and exclusions. The Transcript uses `Agent` for calls and tool references. Raw logs and diagnostics retain the original names. A mismatch fails the Invocation.

A built-in selection grants no permissions. The shell allowlist cannot restrict `WebSearch` or `WebFetch`.

Fake Servers run in process. Their Tools have user-server names such as `mcp__<server>__<tool>`. Claude Code gives a Plugin server the longer form `mcp__plugin_<plugin>_<server>__<tool>`. A skill or hook matcher that expects that form can silently miss the Fake Server.

## Plugin Scope

The bundled Runtime determines what reaches context. A tolerated ambiguity can invalidate reuse. Discovery rejects ambiguous names, noncanonical component paths or case, invalid settings or front matter, unresolved preloads, and preloads beyond the Runtime limit. A standalone Plugin without a Claude manifest must agree with the name Claude Code infers from its directory.

| Input                                                                                            | Reason for Its Scope                                                                                                                                                   |
| ------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Skill and agent front matter                                                                     | Claude Code can list both before a call. Their bodies normally load by name. An agent also loads its preloaded skills.                                                 |
| Skill without `description` or `when_to_use`                                                     | The body can supply its own description. It belongs to the Surface.                                                                                                    |
| Skill with `paths`, a root `SKILL.md` without `skills/`, or an agent selected in Plugin settings | The body can enter without an invocation record. Its name can still fire a Trigger.                                                                                    |
| Manifest and marketplace component paths                                                         | A custom path can replace the ordinary scan. Keep its subtree Surface unless it merely repeats the default scan. An explicit `agents` list can hide agents outside it. |
| Settings, hooks, language server configuration, monitors, styles, themes, and workflows          | These directories and configuration files stay Surface. Treating one as on demand would require proof that every load leaves a record.                                 |
| Other skill files                                                                                | Claude Code reads only `SKILL.md` automatically. A reference has its own dependency even when a skill mentions it.                                                     |

A shell hook, language server, or setting that can inject code or content without a call counts as startup. An unknown hook cannot establish safe reads. Programs directly in `bin/` can run by name. Skill hooks can run unseen code. Plugin agent hooks are ignored. A skill loaded through `paths` can run an embedded command before any observed invocation. Treat such commands as startup even inside fenced code. A root skill with hooks also contributes to startup.

Claude Code substitutes `${CLAUDE_PLUGIN_ROOT}` and `${CLAUDE_SKILL_DIR}` in skill bodies even inside code spans and fences. A bare variable need not expand. An `@path` in a skill body does not attach a file. The same syntax in a typed prompt can. The prompt therefore participates in Observation.

## Evidence Outside the Stream

The SDK stream preserves activity across compaction. Native histories can omit earlier segments and repeat a resumed prefix. The current prompt bounds the Session. Histories supply missing messages in their original position, final token counts, and delivery times. A queued notification cannot establish knowledge before delivery. A background launch does not end an agent. A workflow can start agents without an `Agent` request. The workflow notification establishes completion.

| Blind Spot                                    | Consequence                                                                                                                                                                                                                |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Slash command expansion before the model runs | A prompt expansion can fire a skill without a `Skill` call. Record it without changing what the Plugin hooks decide.                                                                                                       |
| Shell commands embedded in a skill            | Observe the commands after substitution. Scanning the skill body alone would miss the actual paths.                                                                                                                        |
| Agents started by hooks                       | Their calls contribute to Observation. The agent itself is absent from the Transcript. Its skill use makes every loaded Plugin Whole.                                                                                      |
| Shell hook events                             | An event identifies no particular hook. Include every hook of that event. Events missing from the stream need separate evidence. Unobservable events such as `InstructionsLoaded` and `SessionEnd` count in every Session. |
| Tool results                                  | The agent can receive text different from the structured result. Claude Code does not supply a general operation end time. A partial response cannot establish a final reply.                                              |

Skills and agents have separate namespaces. A full `<plugin>:<name>` can include agent subdirectories. A match remains a Trigger even on a failed result since the work may already have run. A known built-in outside all Plugin namespaces observes nothing. Other unresolved names can resolve by suffix across Plugins. They make every loaded Plugin Whole. Bundled plugins can remain active even when bundled skills are disabled. Suppressing them would require a fixed catalog of Runtime names.

## Isolation

`ANTHROPIC_API_KEY` takes precedence over `CLAUDE_CODE_OAUTH_TOKEN` from `claude setup-token`. Missing credentials fail before a Session. Private profiles, disabled project settings and memory, and disabled feature flags and refusal fallback keep host state and alternative models out of the comparison.

Only the Harness can set `experimentalEnvScrubbing`. It applies to its agent Sessions and Votes. The default is `false`. Plugin hooks can then inherit `ANTHROPIC_API_KEY` outside the shell sandbox. Enabling [subprocess environment scrubbing](https://code.claude.com/docs/en/env-vars#what-the-subprocess-environment-scrub-removes) removes the selected credential from subprocess environments. On Linux the scrub can [create empty files](https://github.com/anthropics/claude-code/issues/78072) such as `.env` and `package.json` before the prompt. These files can affect the reply, Evidence, and Resume Data. Their names and sizes cannot distinguish them from legitimate outputs. The switch controls the environment of new Sessions only. It stays out of the Chain Key and Vote digests. Changing it can reuse earlier replies and Votes.

The SDK replaces the environment of the process. Agent Sessions and Votes inherit `PATH` for executable discovery. Linux needs it to locate `bwrap` and `socat`. Unix also inherits `SHELL` when set. Native Windows inherits `SystemRoot`, `ComSpec`, `PATHEXT`, and `CLAUDE_CODE_GIT_BASH_PATH` for shell discovery. No other host variables pass through.

Agent Sessions use `auto`. A safety check that cannot decide produces an Errored Run. An outage must not lower a score. A rejected rate-limit event stops the Harness whose Runs the Session serves. Votes use `dontAsk` and fixed tools. Each Vote needs a separate in-process Evidence server because a server accepts one active transport.

Votes use the `claude_code` preset to retain the built-in guidance for file and shell tools. The preset also includes software engineering instructions and context specific to the Session. The SDK appends the shared Judge instructions to that prompt.

The Claude Harness casting the Votes sets `maxJudgeVoteRetries` in `+config.ts`. The default is `1`. Zero disables fresh Sessions for invalid output. The limit applies independently to each Vote after the SDK finishes its own retries. It changes neither the Evidence nor the number of verdicts required. Changing the limit leaves the digest of a completed Judge score unchanged.

For Votes, `error_max_structured_output_retries` signals invalid output. So does a successful result without `structured_output`. A result with `success` and `is_error` can indicate a refusal or an API error. That Session failed even if the field holds a value.

Plugin Roots need read exemptions. Making them working directories would change the system prompt and allow writes. A read grant does not preapprove a shell command. Outside native Windows, the sandbox must start. It protects the Plugin Copy and confines Vote writes to private temporary storage. The shared `/tmp/claude/` can still carry state between Sessions on macOS.

**Native Windows.** File tool restrictions cannot confine a program that opens files itself. Omitted or `null` domain settings leave the shell unsandboxed. An explicit list including `[]` requires a sandbox and fails before execution. The host must protect Evidence, other Sessions, and the network until native shell isolation is available. Git Bash can expose the host temporary directory as `/tmp`.

**Linux bridge sockets.** The sandbox builds socket names under the child process's `TMPDIR`. A deep Session path can exhaust the Unix socket address before a command starts. Each process gets a private directory directly under the Invocation directory until the SDK query closes. The limit of 64 bytes leaves room for the observed 34-byte suffix and ten more bytes on Linux. A longer path requires a shorter host `TMPDIR`. Falling back to a shared directory would lose isolation.

The bridge needs no file tool grants. `CLAUDE_CODE_TMPDIR`, `TMP`, and `TEMP` still point to Session scratch. This keeps Claude Code's own temporary files private where it honors the override and covers native Windows programs that prefer `TMP` or `TEMP`. Outside Linux `TMPDIR` also points to scratch.

## Continuations and Cost

Tools and the system prompt precede the directory-specific message. Waiting for the first Session of a Conversation or the first successful Vote of a Judge can therefore warm the provider cache. Changing the history would discard thinking blocks and invalidate the cached prefix. A continuation forks a private copy under the original Session ID. A new context message after that history maps earlier working directories to the current one. The first reply can reveal lost reasoning after an account change.

Stored text must recognize native paths, drive paths, and Git Bash mounts. A Windows path in the temporary directory can appear under `/tmp` even when the native spelling uses a drive.

## Sources

The [Agent SDK](https://code.claude.com/docs/en/agent-sdk/typescript.md) documents [tool permissions](https://code.claude.com/docs/en/agent-sdk/custom-tools#control-tool-access), [skill expansion](https://code.claude.com/docs/en/agent-sdk/skills.md), and [Session resumption](https://code.claude.com/docs/en/agent-sdk/sessions.md). [Prompt caching](https://code.claude.com/docs/en/prompt-caching.md) and [environment variables](https://code.claude.com/docs/en/env-vars.md) constrain isolation and reuse.
