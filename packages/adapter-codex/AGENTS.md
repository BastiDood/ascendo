# `@ascendo/adapter-codex`

This package is the Harness of Codex. It derives the Plugin Scope of each Plugin as Codex reads it. It installs the Plugin Set into the Codex home of each Session in the cache layout that Codex loads plugins from. It reports what each Session read from the rollouts of Codex. Every rule of Codex belongs in this package. Read the [package architecture](./ARCHITECTURE.md) before you change how the Harness scopes, installs, isolates, or observes a Plugin.

- Scope the commits of this package as `adapters/codex`.

## Install

- Install each Plugin as real directories with hard links to the Plugin Copy. Codex loads no Plugin whose cache directory is a symbolic link or a junction.
- Write each manifest that Codex reads as a new file without `mcpServers`. A hard link to the original manifest would let Codex start the real MCP servers of the Plugin.

## Rollouts

Observation reads the rollouts that Codex writes below `CODEX_HOME/sessions/`. Their format is internal to Codex and changes without notice.

- Codex has `skills.list` and `skills.read` tools that address files by aliases such as `r0/...`. They are disabled by default. A read through them names no plugin root. Observation would therefore miss it. Observation must resolve those aliases before Ascendo enables those tools.
- Read every rollout before the Runner removes the state directory of the Session. The stream of the SDK carries only the main thread.
