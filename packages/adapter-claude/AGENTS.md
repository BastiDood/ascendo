# `@ascendo/adapter-claude`

This package is the Harness of Claude Code. It derives the Plugin Scope of each Plugin as Claude Code reads it. It runs each Session through the Claude Agent SDK against the Fake Servers and reports what the Session read. Every rule of Claude Code belongs in this package. Read the [package architecture](./ARCHITECTURE.md) before you change how the Harness scopes, loads, isolates, or observes a Plugin.

- Scope the commits of this package as `adapters/claude`.

## Plugin Scope

- Never fall back to a narrower Excerpt. A Plugin Scope that is too narrow reuses Verdicts that an edit made stale.
- Recheck the load paths in the binary of Claude Code each time the lockfile moves the Agent SDK. Every path that Claude Code reads on its own must stay Surface. A path that it starts to read while the scope lists it as on demand makes reuses stale.

## Sessions

- The `tool()` helper of the Agent SDK accepts only Zod shapes. Serve each Tool through the request handlers of the MCP server instead. Its schemas are already JSON Schema.
- `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB` starts every Session in the permission mode `default`, whatever `permissionMode` says. Set the permission mode on the query before you send the prompt.
- Keep `excludeDynamicSections` off. It moves the context of the Session into the first user message, where Claude Code never puts it.
- Pass only the selected credential and the variables listed for executable discovery in the architecture. A desktop app puts account data into the environment of the host.
- Put the Plugin roots into `permissions.blockReadsExemptPaths`, never into `permissions.additionalDirectories`. A working directory changes the system prompt. It also opens the Plugin Copy to writes.
