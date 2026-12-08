# `@ascendo/adapter-claude`

This package is the Harness of Claude Code. It derives the Plugin Scope of each Plugin as Claude Code reads it. It runs each Session through the Claude Agent SDK against the Fake Servers and reports what the Session read. Every rule of Claude Code belongs here, never in core. Read the [package architecture](./ARCHITECTURE.md) before you change how the Harness scopes, loads, isolates, or observes a Plugin.

## Plugin Scope

- The Plugin Scope reproduces the plugin loader and the inline shell scanner of the Claude Code binary that `@anthropic-ai/claude-agent-sdk` bundles. When the lockfile moves that package, check each rule against the new binary. The tests encode the old behavior. They keep passing after the binary drifts.
- Never fall back to a narrower Unit. A Plugin Scope that is too narrow reuses Verdicts that an edit made stale.

## Sessions

- The `tool()` helper of the Agent SDK accepts only Zod shapes. Convert the schemas of a Tool yourself. Never pass a Standard Schema to the helper.
- `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB` starts every Session in the permission mode `default`, whatever `permissionMode` says. Set the permission mode on the query before you send the prompt.
- Keep `excludeDynamicSections` off. It moves the context of the Session into the first user message, where Claude Code never puts it.
- Every Session must pass no host variable besides the credential. A desktop app puts account data into the environment of the host.
- Put the Plugin roots into `permissions.blockReadsExemptPaths`, never into `permissions.additionalDirectories`. A working directory changes the system prompt. It also opens the Plugin Copy to writes.
