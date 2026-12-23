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

- **Check MCP tool names.** Ascendo gives each Fake Server Tool a name such as `mcp__orders__refund`. In Claude Code outside Ascendo, the same Tool from the `support` plugin is `mcp__plugin_support_orders__refund`. Use `^mcp__(plugin_support_)?orders__.*$` to match both forms. A hook of type `mcp_tool` takes an exact `server` name. Use `orders` in Ascendo and `plugin:support:orders` for the plugin server in Claude Code. Check which server the user intends to call before changing the hook.
- **Some files reach every Run.** These are Always-Loaded Files. Each path matches in any letter case:
  - the front matter of every skill, command, and agent
  - everything in `.claude-plugin/`, `hooks/`, `monitors/`, `output-styles/`, `themes/`, and `workflows/`
  - `plugin.json`, `settings.json`, `.mcp.json`, and `.lsp.json` at the plugin root
  - every path that a manifest or marketplace entry names with `./`, except its `source`
- **Some skill bodies reach every Run.** These become Always-Loaded Files too:
  - the body of a skill or command without a `description`
  - the body of a skill or command with `paths`
  - the `SKILL.md` at the plugin root when the plugin has no `skills/` directory
  - the body of the agent named by `agent` in the plugin settings
- **Check code that can run on its own.** Look for shell hooks, programs directly in `bin/`, JavaScript mods, language servers, and the `settings` key in the manifest. Without [declared reads](./config.md#declared-reads), an edit to any loaded plugin can repeat all the Plugin Runs of the Case.
- **Check where the skill runs code.** If a skill defines hooks in its front matter, Ascendo assumes each Run that invokes the skill read every loaded plugin in full. For inline shell commands in a skill or slash command, Ascendo checks the command like any other tool call. Claude Code can run it even inside a code fence. Escape a literal example as `` \!`command` ``.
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
