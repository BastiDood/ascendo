---
name: ascendo-write-case
description: Use when adding or changing an Ascendo Case with its prompt, start state, Fake Servers, and Graders.
---

# Write a Case

Load `Skill(ascendo-glossary)` for the terms and the file contract. Load `Skill(ascendo-eval-suite-designs)` before you choose the Role or write the Graders.

1. **Choose the Role.** Set `role` in the front matter based on what the Case tests. Do this before the first Run.
2. **Choose the Case ID.** Create `evals/+cases/<group>/<case>/`. Settle the ID before the first Pin. Moving the Case later changes its ID.
3. **Write the prompt.** Write the first user message in `+prompt.md`. Under `triggers`, list the skills and agents expected to fire.
4. **Choose the start state.** List the required servers in `session.servers`. Put the starting files in `+workspace/`. For a Conversation, use `Skill(ascendo-glossary)` to choose the Turn to continue with `after`. Omit `session`, `+workspace/`, and `+world.ts` from the Case. Identify what the agent must have said or done for the prompt and Graders to make sense. Put each prerequisite in the relevant Turn directory beside `+prompt.md` under `+graders/`. Use `*.ts` or `*.md`. A failure blocks descendants in that Condition. Keep the measured outcome in the Case.
5. **Fake each missing server.** Each server from the plugin needs `+servers/<server>/`. Follow [the Fake Server procedure](./references/mcp.md) for any that are missing.
6. **Fill the World.** Write the starting rows and the injected errors in `+world.ts` of the Case or its Conversation. Inject errors where the Case tests how the plugin recovers from them.
7. **Generate the types.** Run `asc sync` or call `ascendo:sync_suite`. The World and the Graders rely on its generated types.
8. **Write the Graders.** Put each check of the final state in its own file in `+graders/`.
9. **Run the Case.** Run `asc run lite '<case ID>'`. Keep the quotes to prevent shell expansion. For MCP, use `ascendo:run_suite`.
10. **Verify the premise.** When earlier behavior matters, follow the Conversation guide on the first Recording and every replacement, including refresh. Report any unsupported premise by Case ID, Agent Runtime, and Condition.
11. **Check that the Case discriminates.** A Target should score low in the Baseline Runs and high in the Plugin Runs. A Canary should score high in both. If the scores look different, find out why with `Skill(ascendo-triage-report)`.
