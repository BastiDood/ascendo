# Claude Code

`claude({ ... })` from `@ascendo/adapter-claude` runs Claude Code through the Claude Agent SDK. Its ID defaults to `claude`.

## Settings

| Setting          | Value                                                   |
| ---------------- | ------------------------------------------------------- |
| `model`          | Required. A model ID or alias.                          |
| `effort`         | The reasoning effort.                                   |
| `thinking`       | The thinking mode.                                      |
| `maxTurns`       | The most agent turns per Run.                           |
| `maxBudgetUsd`   | The most a single Run may spend, in USD.                |
| `tools`          | A list of built-ins, `default`, or `{ except: [...] }`. |
| `allowedDomains` | Exact hostnames, `[]` (offline), or `null` (online).    |

Omitted settings use the Claude Agent SDK defaults except for `allowedDomains`. A Judge can use only `Read`, `Grep`, and `Glob`. Its front matter rejects `tools` and `allowedDomains`.

To let a skill download npm packages, set `allowedDomains: ['registry.npmjs.org']` in `claude({ ... })` in `+config.ts`. List each additional host a redirect or download needs. Use hostnames without schemes, ports, paths, or wildcards. A Case or Turn replaces the whole list under the Harness ID. Omit the setting to inherit it. Set `allowedDomains: null` in `+config.ts` or front matter to allow online access. Claude Code uses `auto` mode to review the hosts a command requests. It can still block a connection. To block shell network access for this Harness, use the following front matter.

```yaml
harness:
  claude:
    allowedDomains: []
```

**Web Tools can still send data.** `WebFetch` and `WebSearch` run outside the shell sandbox. To exclude them, use `tools: { except: ['WebFetch', 'WebSearch'] }`. Plugin hooks also run outside the sandbox. Sandboxed commands default to offline access. On native Windows, the shell runs without a sandbox when you omit `allowedDomains` or set it to `null`. Any list (including `[]`) stops the run. Use WSL2 to enforce a list.

`tools` replaces the entire selection. Use `default` to restore the usual tools or `{ except: [...] }` to exclude specific ones. Ascendo accepts only built-in names and stops the Run if Claude Code exposes a different selection. Selecting a tool grants no pre-approval.

See [Claude Code tools](https://code.claude.com/docs/en/tools-reference.md) and [tool access](https://code.claude.com/docs/en/agent-sdk/custom-tools.md#control-tool-access).

## Triggers

A skill or command fires through a call to the `Skill` tool or a prompt that starts with `/<plugin>:<skill>`. An agent fires through a call to the `Agent` tool. `Skill` calls inside subagents count too.

## Gotchas

- **Plugin MCP tools keep user-server names.** Every Fake Server Tool appears as `mcp__<server>__<tool>`. A skill or hook matcher written for `mcp__plugin_<plugin>_<server>__<tool>` never matches in a Run.
- **Some files reach every Run.** These are Always-Loaded Files. Each path matches in any letter case:
  - the front matter of every skill, command, and agent
  - everything in `.claude-plugin/`, `hooks/`, `monitors/`, `bin/`, `output-styles/`, `themes/`, and `workflows/`
  - `plugin.json`, `settings.json`, `.mcp.json`, and `.lsp.json` at the plugin root
  - every path that a manifest or marketplace entry names with `./`, except its `source`
- **Some skill bodies reach every Run.** These become Always-Loaded Files too:
  - the body of a skill or command without a `description`
  - the body of a skill or command with `paths`
  - the `SKILL.md` at the plugin root when the plugin has no `skills/` directory
  - the body of the agent named by `agent` in the plugin settings
- **Claude Code loads only `SKILL.md` of a skill directory.** Every script, data file, and other Markdown file there is an Excerpt of its own. It reaches a Run only when a tool call or the prompt names it.
- **Plugin code hides what a Run read.** A Run where plugin code ran counts as having read every loaded plugin in full. Hooks, monitors, language servers, executables on the shell path, and unknown manifest keys run code in every Run. A skill or command with hooks or an inline shell command runs code in each Run that loads it. A fenced code block does not exempt an inline shell command. Escape it as `` \!`command` `` instead.
- **Some tools hide what a Run read.** A Run that uses `Monitor`, `Workflow`, `RunWorkflow`, `CronCreate`, `ScheduleWakeup`, or `RemoteTrigger` is a Pessimized Run.
- **Native Windows has no sandbox.** There, Claude Code asks about each file-reading shell command that it recognizes outside the working directory. A program that opens files itself can still read every file of your user account. Use WSL2 to confine it.

## Load Failures

Ascendo fails the Run where Claude Code would tolerate a plugin but read it differently than written. The error names the plugin and the file. Typical causes:

- a manifest, `settings.json`, or front matter that does not parse
- a front matter value of the wrong shape
- a skill directory with two spellings of `SKILL.md`
- any spelling other than `SKILL.md`
- a component file whose extension is not exactly `.md`
- a component directory or `settings.json` in another letter case
- a preload or an `agent` setting that names no single skill, command, or agent of the plugin
- two skills or commands with one name, such as `skills/a.b/` and `skills/a-b/`, or two agents with one name
- a directory name that differs from the plugin name when the plugin has neither `.claude-plugin/plugin.json` nor a marketplace entry
