# `@ascendo/adapter-claude`

## Plugin Model

- The plugin model reproduces the plugin loader and the inline shell scanner of the Claude Code binary that `@anthropic-ai/claude-agent-sdk` bundles. They were last checked against 0.3.337. When the lockfile moves that package, check each rule against the new binary. The tests encode the old behavior. They keep passing after the binary drifts.
- Never fall back to a narrower unit. A model that is too narrow reuses verdicts that an edit made stale.
