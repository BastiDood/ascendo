# Ascendo

An offline evaluation runner for Claude Code plugins. It fakes each MCP server of a plugin with a SQLite-backed implementation, runs the plugin through a harness adapter (Claude Code through the Claude Agent SDK), and grades the result. See [the architecture](./ARCHITECTURE.md) before you change behavior, and update it when a decision changes.

## Typical Workflow

When testing the Ascendo CLI:

1. Run `pnpm asc` as the base command.

After implementing a feature, fixing a bug, refactoring modules, or any other notable change to the codebase:

1. Run the linter `pnpm lint:fix`.
2. Run the formatter `pnpm fmt:fix`.
3. Run the type checker `pnpm check`.
4. Run the tests `pnpm test`.
