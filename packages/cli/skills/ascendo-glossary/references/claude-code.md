# Claude Code

`claude()` from `@ascendo/adapter-claude` runs Claude Code through the Claude Agent SDK. Its ID defaults to `claude`. Pass an options object to override settings.

## Settings

Ascendo defaults to `claude-sonnet-5-6` at `medium` effort for agent Sessions and `claude-haiku-5-5` at `low` effort for Votes. See [Claude models](https://platform.claude.com/docs/en/models/overview.md) and the [Agent SDK options](https://code.claude.com/docs/en/agent-sdk/typescript.md).

Set `model` to a full ID such as `claude-opus-5-6`. Full IDs are pinned. Replace the aliases `opus`, `sonnet`, `haiku`, `best`, and `default` wherever you find them. They [move to newer models](https://code.claude.com/docs/en/model-config). Ascendo sees only the unchanged alias and reuses Runs of the older model. Without `model`, an upgrade of Ascendo can change the default. Before you change the model, follow the recalibration steps of `Skill(ascendo-triage-report)`.

The Claude Agent SDK can [exhaust its retries without valid structured output](https://code.claude.com/docs/en/agent-sdk/structured-outputs.md). It reports `error_max_structured_output_retries` in that case. Ascendo retries the affected Vote in a fresh Session. A valid Vote with `value: null` is Unavailable and is not retried.

Set `maxJudgeVoteRetries` on the `claude()` that casts Votes in `+config.ts`. It permits `1` extra Session per Vote by default when the SDK returns invalid structured output. Set it to `0` to disable retries by Ascendo. It leaves SDK retries and the required number of Votes unchanged.

For both roles, you can set `model`, `effort`, `thinking`, `maxTurns`, and `maxBudgetUsd`. Only agents accept `tools` and `allowedDomains`. A Judge can use `Write` and `Edit` only in the private temporary directory of its Vote. Run saved scripts with `Bash`.

`tools` replaces the entire selection. List [built-in tool names](https://code.claude.com/docs/en/tools-reference.md), use `default` to restore the usual tools, or use `{ except: [...] }` to exclude specific ones. Ascendo stops the Run if Claude Code exposes a different selection. Selecting a tool grants no pre-approval.

Use `Agent` in `tools`, exclusions, and tool Graders such as `tool({ claude: 'Agent' })`. Claude Code [lists the same tool as `Task` in `system:init`](https://code.claude.com/docs/en/agent-sdk/subagents#detect-subagent-invocation). Ascendo records calls and tool references as `Agent` in the transcript. Keep the original name when quoting a raw log or diagnostic.

A Session that reaches `maxTurns` is errored. Its report has no Verdict.

See [shell network access](./config.md#shell-network-access) for `allowedDomains`. Claude Code can still block a connection in `auto` mode.

**Web Tools can still send data.** `WebFetch` and `WebSearch` run outside the shell sandbox. To exclude them, use `tools: { except: ['WebFetch', 'WebSearch'] }`. Plugin hooks also run outside the sandbox. Sandboxed commands default to offline access. On native Windows, the shell runs without a sandbox when you omit `allowedDomains` or set it to `null`. Any list (including `[]`) stops the run. Use WSL2 to enforce a list.

## Shell Environment

Plugin hooks can inherit `ANTHROPIC_API_KEY` by default. Set `claude({ experimentalEnvScrubbing: true })` in `+config.ts` to strip the credential from subprocess environments for agent Sessions and Votes. Configure a separate Claude Judge on its own `claude()` call. Front matter cannot override this setting. Changing it leaves stored Runs and Votes eligible for reuse. On Linux the scrub can create empty files such as `.env` and `package.json` before the first prompt. Check for them when a Grader reports unexpected Workspace changes.

Check executable discovery in the environment that starts `asc run` or `asc mcp`. Agent Sessions and Votes inherit `PATH` and use private home and temporary directories. Unix also passes through `SHELL` when set. Native Windows passes through `SystemRoot`, `ComSpec`, `PATHEXT`, and `CLAUDE_CODE_GIT_BASH_PATH`.

- On Linux or WSL2, run `command -v bwrap` and `command -v socat` in that environment. The sandbox needs both. If either is missing, check the installation of `bubblewrap` and `socat` and the launcher's `PATH`.
- On native Windows, if Claude Code cannot find Git Bash, set `CLAUDE_CODE_GIT_BASH_PATH` to the absolute path of Git for Windows' `bash.exe` before starting Ascendo.

## Triggers

A skill fires through a call to the `Skill` tool or a prompt that starts with `/<plugin>:<skill>`. An agent fires through a call to the `Agent` tool. `Skill` calls inside subagents count too.

## Gotchas

- **Check MCP tool names.** Ascendo gives each Fake Server Tool a name such as `mcp__orders__refund`. In Claude Code outside Ascendo, the same Tool from the `support` plugin is `mcp__plugin_support_orders__refund`. Use `^mcp__(plugin_support_)?orders__.*$` to match both forms. A hook of type `mcp_tool` takes an exact `server` name. Use `orders` in Ascendo and `plugin:support:orders` for the plugin server in Claude Code. Check which server the user intends to call before changing the hook.
- **Some files reach every Run.** These are Always-Loaded Files. Each path matches in any letter case:
  - the front matter of every skill and agent
  - everything in `.claude-plugin/`, `hooks/`, `monitors/`, `output-styles/`, `themes/`, and `workflows/`
  - `plugin.json`, `settings.json`, `.mcp.json`, and `.lsp.json` at the plugin root
  - every path starting with `./` in a manifest or marketplace entry, except its `source` and a path that Claude Code loads anyway (e.g., `./skills/` or `./agents/reviewer.md`)
- **Some skill bodies reach every Run.** These become Always-Loaded Files too:
  - the body of a skill with neither a `description` nor a `when_to_use`
  - the body of a skill with `paths`
  - the `SKILL.md` at the plugin root when the plugin has no `skills/` directory
  - the body of the agent named by `agent` in the plugin settings
- **Check code that can run on its own.** Look for shell hooks, programs directly in `bin/`, JavaScript mods, language servers, and the `settings` key in the manifest. Without [declared reads](./config.md#declared-reads), an edit to any loaded plugin can repeat all the Plugin Runs of the Case.
- **Check where the skill runs code.** If a skill defines hooks in its front matter, Ascendo assumes each Run that invokes the skill read every loaded plugin in full. For inline shell commands in a skill, Ascendo checks the command like any other tool call. Claude Code can run it even inside a code fence. Escape a literal example as `` \!`command` ``.
- **Native Windows has no sandbox.** There, Claude Code asks about each file-reading shell command that it recognizes outside the working directory. A program that opens files itself can still read every file of your user account. Use WSL2 to confine it.

## Load Failures

Ascendo fails the Run where Claude Code would tolerate a plugin but read it differently than written. The error identifies the plugin and the file. Typical causes:

- a manifest, `settings.json`, or front matter that does not parse
- a front matter value of the wrong shape
- a skill directory with two spellings of `SKILL.md`
- any spelling other than `SKILL.md`
- a component file whose extension is not exactly `.md`
- a component directory or `settings.json` in another letter case
- a preload that fails to match exactly one eligible skill or an `agent` setting that fails to match exactly one plugin agent
- two skills with one name, such as `skills/a.b/` and `skills/a-b/`, or two agents with one name
- a directory name that differs from the plugin name when the plugin has neither `.claude-plugin/plugin.json` nor a marketplace entry
