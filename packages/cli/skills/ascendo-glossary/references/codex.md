# Codex

`codex({ ... })` from `@ascendo/adapter-codex` runs Codex through the Codex SDK. Its ID defaults to `codex`.

## Settings

| Setting  | Value                                   |
| -------- | --------------------------------------- |
| `model`  | Required. A model of the Codex catalog. |
| `effort` | The reasoning effort.                   |

A Case can override either of them under `codex` in its front matter. `judge` names the Agent Runtime that casts the Judge votes. Without it, Codex judges its own Runs with these settings. Codex reports no price. The report shows tokens and no cost for its Runs.

## Tool Names

Ascendo names each tool use of Codex in the transcript:

| Tool Use         | Name                    | Input                           |
| ---------------- | ----------------------- | ------------------------------- |
| Shell Command    | `shell`                 | `{ command }`                   |
| File Change      | `apply_patch`           | `{ changes: [{ path, kind }] }` |
| Fake Server Tool | `mcp__<server>__<tool>` | the input as sent               |

Use these names in `toolUsed` and under `codex` in `toolsUsedInOrder`.

## Triggers

- A prompt that mentions `$<plugin>:<skill>` fires that skill.
- Otherwise, a skill fires only when a successful shell command prints its `SKILL.md` with the `name: <skill>` line. A check for the file or a glob does not count.
- A skill that only a subagent reads does not count. Neither does a skill that the model follows from its description alone.

## Gotchas

- **Agent Triggers fail.** Codex has no plugin agents. A Case whose `triggers` lists agents fails on Codex. Set `harness` on such a Case to your Claude Code Agent Runtime.
- **Linked mentions hide what a Run read.** A prompt with a mention such as `[$triage](path/to/SKILL.md)` fires no Trigger. It also turns the Run into a Pessimized Run for every loaded plugin.
- **More files reach every Run.** Besides the skill front matter, the manifests, and the files outside the skill directories, these become Always-Loaded Files:
  - `agents/openai.yaml` in a skill directory
  - every path that a manifest or marketplace entry names outside `skills` and `source` (e.g., `apps` or interface assets). This holds even inside a skill directory.
  - every path below `extensions` in a manifest
- **Hooks hide what a Run read.** A plugin with hooks runs code in every Run. Every Run of such a Case counts as having read every loaded plugin in full.
- **Secrets stay out of the shell.** The shell commands of the agent get no environment variable whose name contains `KEY`, `SECRET`, or `TOKEN`.
- **No project instructions.** Codex reads no `AGENTS.md` and no memories in a Run.

## Load Failures

Where Codex would silently skip a skill or a `skills` path, Ascendo fails the Run instead. The error names the file. Ascendo also rejects two things that Codex accepts:

- a `skills` path that points at the plugin root itself (e.g., `./.`)
- a `name` or `description` that YAML reads as something other than text (e.g., `7`)
