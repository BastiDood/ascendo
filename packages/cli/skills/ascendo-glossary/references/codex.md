# Codex

`codex()` from `@ascendo/adapter-codex` runs Codex through the Codex SDK. Its ID defaults to `codex`. Pass an options object to override settings.

## Settings

Ascendo defaults to `gpt-6.1-terra` at `medium` effort for agent Sessions and `gpt-6-luna` at `low` effort for Votes. See [Codex models](https://learn.chatgpt.com/docs/models.md) and the [Codex configuration reference](https://learn.chatgpt.com/docs/config-file/config-reference.md).

Set `model` to a full ID such as `gpt-6.1-terra`. An upgrade of Ascendo can change its default. Before you change the model, follow the recalibration steps of `Skill(ascendo-triage-report)`.

For both roles, you can set `model` and `effort`. Only agents accept `allowedDomains`, `webSearchMode`, `shellTool`, `viewImage`, and `updatePlan`. Use these keys in Ascendo even when the Codex configuration file uses different names.

Ascendo disables hosted search by default. Enabling it is independent of shell network access. Ascendo cannot verify which tools Codex exposes. A Judge runs read-only with search disabled. Codex reports tokens without a price.

See [shell network access](./config.md#shell-network-access) for `allowedDomains`. The Codex proxy permits all public hosts when you set `allowedDomains: null`. Filesystem restrictions still apply.

Codex uses its experimental network proxy for listed hosts. Programs that ignore the proxy may fail. The agent can write the Workspace and its temporary directory. It can read installed Plugins. Programs outside the system paths may be unavailable.

## Tool Names

Use the `name` of a `tool` step in `trace.transcript`. A Codex rollout is the persisted history of one thread. A request retains its native name and optional namespace. Custom tools such as `apply_patch` can take an opaque string. A script of the agent can run a command without a request. Use `tool('exec_command').completed` to check it. A read action requires a `read` entry with a path in `parsed_cmd`. Inspect `reads` of the step for the files. Ascendo does not parse shell commands.

Use `tool({ server, name })` to name a Fake Server Tool. Use `inDispatchOrder` when acceptance at the servers matters.

Each completed web search is one step without `requested`. Its input is `{ query, action }`. `action.type` distinguishes `search`, `open_page`, and `find_in_page`. One search can include several queries in `action.queries`.

## Triggers

- A prompt that mentions `$<plugin>:<skill>` or links `[$<skill>](path/to/SKILL.md)` fires that skill.
- Otherwise, a skill fires only when a successful shell command prints its `SKILL.md` with the `name: <skill>` line. A check for the file or a glob does not count.
- A subagent's successful read counts when its own history shows the skill name. Each skill counts once per thread. Following the description alone does not count.

## Gotchas

- **Skill descriptions differ from the Codex default.** By default, Codex lists each skill to the model by its name and path only. The model then picks a skill by its name. Ascendo turns this off. The model sees each `description`, as it does on Claude Code. A Trigger rate on Codex can therefore differ from what a Codex user with the default settings gets.
- **Codex loads no agents of a plugin.** A Case can still list them under `triggers` if the Suite also configures Claude Code. The Codex report leaves them out. A Suite with only Codex stops with an error.
- **Some files reach every Run.** These are Always-Loaded Files:
  - the front matter of every `SKILL.md`
  - every manifest
  - everything in `.codex-plugin/` and `hooks/`
  - `.mcp.json`, `mcp.json`, and `.app.json`
  - `agents/openai.yaml` in a skill directory
  - every path that a manifest or marketplace entry names outside `skills` and `source` (e.g., `apps` or interface assets). This holds even inside a skill directory.
  - every path below `extensions` in a manifest
- **Skill directories load on demand.** A skill loads its `SKILL.md` body when it runs. Ascendo can also count files that a prompt, tool call, tool output, or declared program names.
- **Ascendo cannot run plugin hooks on Codex.** Codex runs hooks that the user trusts. The Codex SDK gives Ascendo no way to grant that trust. Every Case still runs on Codex. A Case that depends on a hook can fail there although the plugin is fine. If the Suite configures several Agent Runtimes, suggest a skill in place of the hook. Write no Case that depends on a hook that must stay. Tell the user which behavior the Codex results omit.
- **Secrets stay out of the shell.** The shell commands of the agent get no environment variable whose name contains `KEY`, `SECRET`, or `TOKEN`.
- **No project instructions.** Codex reads no `AGENTS.md` and no memories in a Run.

## Load Failures

Where Codex would silently skip a skill or a `skills` path, Ascendo fails the Run instead. The error names the file. Ascendo also rejects two things that Codex accepts:

- a `skills` path that points at the plugin root itself (e.g., `./.`)
- a `name` or `description` that YAML reads as something other than text (e.g., `7`)
