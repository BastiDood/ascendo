# Codex

`codex({ ... })` from `@ascendo/adapter-codex` runs Codex through the Codex SDK. Its ID defaults to `codex`.

## Settings

| Setting          | Value                                                           |
| ---------------- | --------------------------------------------------------------- |
| `model`          | Required. A model of the Codex catalog.                         |
| `effort`         | The reasoning effort.                                           |
| `webSearchMode`  | `disabled` (default), `cached`, `indexed`, or `live`.           |
| `shellTool`      | Boolean. Controls the native shell tools.                       |
| `viewImage`      | Boolean. Controls the local image viewer.                       |
| `updatePlan`     | Boolean. Controls the plan update tool.                         |
| `allowedDomains` | Exact hostnames, `[]` (offline by default), or `null` (online). |

Omitted settings use the Codex defaults except for `webSearchMode` and `allowedDomains`. Hosted search is independent of shell access. Ascendo cannot verify which tools Codex exposes. There is no general tool allowlist or separate fetch switch.

To let a skill download npm packages, set `allowedDomains: ['registry.npmjs.org']` in `codex({ ... })` in `+config.ts`. List each additional host a redirect or download needs. Use hostnames without schemes, ports, paths, or wildcards. A Case or Turn replaces the whole list under the Harness ID. Omit the setting to inherit it. Set `allowedDomains: null` in `+config.ts` or front matter to allow online access. The proxy then allows all public hosts. The filesystem restrictions stay in place. To block shell network access for this Harness, use the following front matter.

```yaml
harness:
  codex:
    allowedDomains: []
```

Codex uses its experimental network proxy for listed hosts. Programs that ignore the proxy may fail. A Judge cannot use this setting. The agent can write the Workspace and its temporary directory. It can read installed Plugins. Programs outside the system paths may be unavailable.

A Judge runs read-only with search disabled. Its front matter accepts only `model` and `effort` as Codex overrides. Codex reports tokens without a price.

See [web search modes](https://learn.chatgpt.com/docs/config-file/config-basic.md#web-search-mode) and the [Codex configuration reference](https://learn.chatgpt.com/docs/config-file/config-reference.md).

## Tool Names

Use the `name` of a `tool` step in `trace.transcript`. A Codex rollout is the persisted history of one thread. A request retains its native name and optional namespace. Custom tools such as `apply_patch` can take an opaque string. A script of the agent can run a command without a request. Use `toolExecutionCompleted` to check it. A read action requires a `read` entry with a path in `parsed_cmd`. Inspect `reads` of the step for the files. Ascendo does not parse shell commands.

Use `{ server, tool }` to name a Fake Server Tool. Use `serverReceivedToolCallsInOrder` when acceptance at the servers matters.

Each completed web search is one step without `requested`. Its input is `{ query, action }`. `action.type` distinguishes `search`, `open_page`, and `find_in_page`. One search can include several queries in `action.queries`.

## Triggers

- A prompt that mentions `$<plugin>:<skill>` or links `[$<skill>](path/to/SKILL.md)` fires that skill.
- Otherwise, a skill fires only when a successful shell command prints its `SKILL.md` with the `name: <skill>` line. A check for the file or a glob does not count.
- A subagent's successful read counts when its own history shows the skill name. Each skill counts once per thread. Following the description alone does not count.

## Gotchas

- **Skill descriptions differ from the Codex default.** By default, Codex lists each skill to the model by its name and path only. The model then picks a skill by its name. Ascendo turns this off. The model sees each `description`, as it does on Claude Code. A Trigger rate on Codex can therefore differ from what a Codex user with the default settings gets.
- **Agent Triggers fail.** Codex has no plugin agents. A Case whose `triggers` lists agents fails on Codex. Set `harness` on such a Case to your Claude Code Agent Runtime.
- **Some files reach every Run.** These are Always-Loaded Files:
  - the front matter of every `SKILL.md`
  - every manifest
  - everything in `.codex-plugin/` and `hooks/`
  - `.mcp.json`, `mcp.json`, and `.app.json`
  - `agents/openai.yaml` in a skill directory
  - every path that a manifest or marketplace entry names outside `skills` and `source` (e.g., `apps` or interface assets). This holds even inside a skill directory.
  - every path below `extensions` in a manifest
- **Other files load on demand.** A skill loads its `SKILL.md` body when it runs. Ascendo can also count files that a prompt, tool call, tool output, or declared program names.
- **Ascendo cannot run plugin hooks on Codex.** Codex runs hooks that the user trusts. The Codex SDK gives Ascendo no way to grant that trust. Tell the user which behavior the Codex results omit. If a Case needs a hook that also works on Claude Code, ask before excluding Codex. Use `harness: { claude: {} }` in `+prompt.md` for the default Claude Code ID.
- **Secrets stay out of the shell.** The shell commands of the agent get no environment variable whose name contains `KEY`, `SECRET`, or `TOKEN`.
- **No project instructions.** Codex reads no `AGENTS.md` and no memories in a Run.

## Load Failures

Where Codex would silently skip a skill or a `skills` path, Ascendo fails the Run instead. The error names the file. Ascendo also rejects two things that Codex accepts:

- a `skills` path that points at the plugin root itself (e.g., `./.`)
- a `name` or `description` that YAML reads as something other than text (e.g., `7`)
