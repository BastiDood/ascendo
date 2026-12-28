---
name: ascendo-reuse-friendly-plugin-layouts
description: Plugin structure conventions that keep Ascendo reruns few and cheap. Use when creating, splitting, or reviewing a plugin that an Ascendo Suite evaluates.
---

# Reuse-Friendly Plugin Layouts

Load `Skill(ascendo-glossary)` for the terms.

If one Run used a changed file, Ascendo repeats all the Plugin Runs of that Case. It tracks each file on its own. Keep unrelated instructions in separate files. Check the Always-Loaded Files for each Agent Runtime in `Skill(ascendo-glossary)`.

## Keep Edits Local

1. **Split the branches of a large skill into Markdown files.** Point to each one from the `SKILL.md` with the condition for reading it. An edit of one branch then reruns only the Cases that read it. A file that every Case reads saves nothing.
2. **Make it clear when to read a file.** An agent that opens a file only now and then can skip it in every stored Run. An edit of the file then leaves the Case alone. List such a file under `triggers.files` of the Case.
3. **Keep the Always-Loaded Files few.** Manifests, hooks, settings, and the other paths that the Agent Runtime reads on its own reach every Run. An edit to one of them reruns every Case that loads the plugin. In a manifest or a marketplace entry, formatting and these descriptive fields are exempt: `version`, `description`, `author`, `homepage`, `repository`, `license`, and `keywords`. Ascendo trusts that the plugin never reads or modifies its own manifest. If it does, run `asc run lite --refresh plugin` after a change to such a field.
4. **Expect skill front matter to be always loaded.** Every skill description reaches every Run. Changing one reruns every Case that loads the plugin. Batch such changes.
5. **Give every skill a description.** Depending on the Agent Runtime, a skill without one either loads in full in every Run or fails to load.
6. **Declare `triggers` in the Suite.** A Case then reruns after an edit of a declared skill, agent, or file even if no stored Run used it.

## Check Skill Edits Beyond the Cases You Tuned

Repeated edits can overfit a skill to familiar Cases. Its scores can rise while it gets worse on other inputs. Edit the general rule the skill should follow. Check it occasionally on a prompt or World you did not use to guide the edit. A quick manual check can be enough.

If you need fresh Plugin Runs for selected Cases that Ascendo would otherwise reuse, use `asc run lite --refresh plugin` with their Case globs. Each Attempt starts over at the first message. Cases that share an earlier message with a selected Case get new Sessions too.

## Keep What a Run Read Visible

Start with the report. For a Pessimized Run, check the reason and any prompt, tool call, or output that caused it. For a Disclosed Run, check the declaration that Ascendo trusted. A Disclosure can name just the plugin when code can run without a tool call.

1. **Give the agent a full path.** A directory, a glob, or a relative path after `cd` can hide which file the agent read. Ascendo then assumes it read the whole plugin. Keep instructions in Markdown. Ascendo treats other files as possible programs.
2. **Check whether a declaration would help.** An undeclared script can force a rerun after any edit to any loaded plugin. On Claude Code, a shell hook or a command in `bin/` can affect every Case that loads the plugin. If those reruns are costly, [map the reads](./references/script-reads.md) before editing `dangerouslyDeclaredReads` in `+config.ts`. Keep the default if you cannot verify the list.
3. **Check the hook command before rewriting it.** A command such as `python3 "${CLAUDE_PLUGIN_ROOT}/scripts/guard.py"` lets Ascendo use the script's own entry. A relative path after `cd` can require one list for all commands in `hooks/hooks.json`. Keep that list if the hooks run together or the user rarely edits their files.
4. **Avoid hooks if the Suite configures several Agent Runtimes.** Ascendo cannot run them on Codex. Suggest a skill with the same rule. Keep a hook only if nothing else can enforce its rule.
5. **Preserve when the hook runs.** A hook in a skill's front matter applies only after the skill loads. Moving it to `hooks/hooks.json` lets it run in any Session that loads the plugin. Ask the user before changing that behavior.
6. **Check shared programs.** One entry covers every call to a script. If different arguments select different files, [check whether separate scripts would save reruns](./references/script-reads.md#split-a-program-by-its-jobs).

## Keep the Plugin Runnable Offline

- **Write no state into the plugin directory.** Ascendo loads a read-only copy of your plugin. Store state in the data directory of your Agent Runtime instead.
- **Check the tool name in each environment.** Ascendo registers Fake Servers as user servers. See the Claude Code reference of `Skill(ascendo-glossary)` for a hook matcher that also accepts plugin tool names.
- **Keep the Suite and the plugin apart.** If your Suite imports a file from your plugin, every edit to that file changes both at once. Ascendo reports such an edit as a conflict with the Pin.
