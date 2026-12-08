# `@ascendo/adapter-codex`

This package is the Harness of Codex. It derives the Plugin Scope of each Plugin as Codex reads it. It installs the Plugin Set into each Session as `codex plugin add` would. It reports what each Session read from the rollouts of Codex. Every rule of Codex belongs here, never in core. Read the [package architecture](./ARCHITECTURE.md) before you change how the Harness scopes, installs, isolates, or observes a Plugin.

## Skills

- The skill rules follow the Codex of the lockfile. After a Codex upgrade, compare how Codex finds, parses, and names the front matter of a `SKILL.md` with the Plugin Scope.

## Install

- Install each Plugin as real directories with hard links to the Plugin Copy. Codex loads no Plugin whose cache directory is a symbolic link or a junction.
- Write each manifest that Codex reads as a new file without `mcpServers`. A hard link to the original manifest would let Codex start the real MCP servers of the Plugin.

## Rollouts

Observation reads the rollouts that Codex writes below `CODEX_HOME/sessions/`. Their format is internal to Codex and changes without notice.

- After a Codex upgrade, compare the `response_item` payload types and the `item_completed` step types of a real rollout with the tool items that observation reads. The reader skips every unknown type. A new kind of tool call would therefore hide its reads.
- Codex has `skills.list` and `skills.read` tools that address files by aliases such as `r0/...`. They are disabled by default. A read through them names no plugin root. Observation would therefore miss it. Observation must resolve those aliases before Ascendo enables those tools.
- Read every rollout before core removes the state directory of the Session. The stream of the SDK carries only the main thread.
