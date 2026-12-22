---
name: ascendo-reuse-friendly-plugin-layouts
description: Plugin structure conventions that keep Ascendo reruns few and cheap. Use when creating, splitting, or reviewing a plugin that an Ascendo Suite evaluates.
---

# Reuse-Friendly Plugin Layouts

Load `Skill(ascendo-glossary)` for the terms.

Ascendo stores every Run. After an edit to your plugin, it reruns only the Cases whose stored Runs read a changed Excerpt. The savings depend on Ascendo seeing which files a Run touched. Where it cannot see that, it assumes the Run loaded the whole plugin. So build the plugin from small, separate files and avoid anything that hides what the agent opened. Each Agent Runtime adds its own Always-Loaded Files and its own ways to run plugin code. The reference of each Agent Runtime in `Skill(ascendo-glossary)` lists them.

## Keep Edits Local

1. **Split the branches of a large skill into Markdown files inside its skill directory.** Ascendo tracks each file separately. When you edit one branch, only the Cases whose Runs read that file run again.
2. **Keep the Always-Loaded Files few.** Manifests, hooks, settings, and the other paths that the Agent Runtime reads on its own reach every Run. An edit to one of them reruns every Case that loads the plugin. In a manifest or a marketplace entry, formatting and these descriptive fields are exempt: `version`, `description`, `author`, `homepage`, `repository`, `license`, and `keywords`. Ascendo trusts that the plugin never reads or modifies its own manifest. If it does, run `asc run lite --refresh plugin` after a change to such a field.
3. **Expect skill front matter to be always loaded.** Every skill description reaches every Run. Changing one reruns every Case that loads the plugin. Batch such changes.
4. **Give every skill a description.** Depending on the Agent Runtime, a skill without one either loads in full in every Run or fails to load.

## Check Skill Edits Beyond the Cases You Tuned

Repeated edits can overfit a skill to familiar Cases. Its scores can rise while it gets worse on other inputs. Edit the general rule the skill should follow. Check it occasionally on a prompt or World you did not use to guide the edit. A quick manual check can be enough.

If you need fresh Plugin Runs for selected Cases that Ascendo would otherwise reuse, use `asc run lite --refresh plugin` with their Case globs. Refresh can replace the Recordings of the Turns those Cases continue. Other Cases that share a Recording can then rerun later.

## Keep What a Run Read Visible

When you edit a plugin, every Case with a Pessimized Run for that plugin runs again.

1. **Avoid hooks.** If a plugin has hooks that run code in every Run, every plugin in the Case becomes Always Loaded in full. Any edit to any of them then reruns every Case that loads them.
2. **Avoid code that runs when a skill loads.** Some Agent Runtimes run code embedded in a skill before the model sees the text. A Run that loads such a skill counts as having read every loaded plugin.
3. **Prefer Markdown to scripts and data files.** Ascendo treats only Markdown as plain text. If the prompt, a tool call, or a tool output names any other file of a plugin, the Run counts as having read every loaded plugin. A script could have read anything.
4. **Declare what each script reads.** `dangerouslyDeclaredReads` in `+config.ts` lists the files that each script can read. A Run that names a declared script then counts as having read only those files. Ascendo trusts the declaration and marks each such Run as a Disclosed Run. Follow [the script reads procedure](./references/script-reads.md) to find what a script reads.
5. **Put a script that several skills share at the plugin root.** A script inside one skill directory looks like part of that skill. At the plugin root, one `dangerouslyDeclaredReads` entry covers it for every skill.
6. **Name files by their full path in skill text.** If a tool call reaches a plugin through its root directory, a directory, a glob, or a variable, the Run counts as having read the whole plugin. The same happens after a `cd` into the plugin followed by a relative path.

For each Pessimized Run, the report shows the reason and the cause. The cause is the tool call or the line of output to avoid. For each Disclosed Run, the report shows the declared scripts and the tool call or line of output that named them.

## Keep the Plugin Runnable Offline

- **Write no state into the plugin directory.** Ascendo loads a read-only copy of your plugin. Store state in the data directory of your Agent Runtime instead.
- **Name MCP tools by their user-server names.** Ascendo registers each declared MCP server of your plugin as a user server. On every Agent Runtime, its tools are named `mcp__<server>__<tool>`. A skill or hook matcher that expects any other form never matches them.
- **Keep the Suite and the plugin apart.** If your Suite imports a file from your plugin, every edit to that file changes both at once. Ascendo reports such an edit as a conflict with the Pin.
