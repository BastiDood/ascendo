# `@ascendo/adapter-codex`

## Skills

- The skill rules follow Codex 0.172.0. After a Codex upgrade, compare how Codex finds, parses, and names the front matter of a `SKILL.md` with the scope.

## Rollouts

Observation reads the rollouts that Codex writes below `CODEX_HOME/sessions/`. Their format is internal to Codex and changes without notice.

- After a Codex upgrade, compare the `response_item` payload types and the `item_completed` step types of a real rollout with the tool items that observation reads. The reader skips every unknown type. A new kind of tool call would therefore hide its reads.
- Codex 0.172.0 has `skills.list` and `skills.read` tools that address files by aliases such as `r0/...`. They are disabled by default. A read through them names no plugin root. Observation would therefore miss it. Observation must resolve those aliases before Ascendo enables those tools.
