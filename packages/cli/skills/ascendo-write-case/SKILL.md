---
name: ascendo-write-case
description: Use when adding or changing an Ascendo Case with its prompt, start state, Fake Servers, and Graders.
---

# Write a Case

Load `Skill(ascendo-glossary)` for the terms and the file contract. Load `Skill(ascendo-eval-suite-designs)` before you choose the Role or write the Graders.

1. **Choose the Role.** Set `role` in the front matter based on what the Case tests. Do this before the first Run.
2. **Choose the Case ID.** Create `evals/+cases/<group>/<case>/`. Settle the ID before the first Pin. Moving the Case later changes its ID.
3. **Write the prompt.** Write one user message in `+prompt.md`. Do not name the skill that the agent should find. Under `triggers`, list every skill, agent, and reference file that the Case is meant to exercise. An edit of a declared one always reruns the Case.
4. **Choose the start state.** List the required servers in `session.servers`. Put the starting files in `+workspace/`. If the message answers a reply of the agent, set `after` to the ID of the Case with the earlier message. Omit `session`, `+workspace/`, and `+world.ts` then. `Skill(ascendo-eval-suite-designs)` helps you decide whether you need `after`.
5. **Fake each missing server.** Each server from the plugin needs `+servers/<server>/`. Follow [the Fake Server procedure](./references/mcp.md) for any that are missing.
6. **Fill the World.** Write the starting rows and the injected errors in `+world.ts` of the Root Case. Inject errors where the Case tests how the plugin recovers from them.
7. **Generate the types.** Run `asc sync` or call `ascendo:sync_suite`. The World and the Graders rely on its generated types.
8. **Write the Graders.** Put each check of the final state in its own file in `+graders/`. Every Case needs at least one. If the next message makes no sense after a failure, set `blockOnFailure: true` on that Grader of the earlier Case. One such failure with the plugin fails `asc run`.
9. **Run the Case.** Run `asc run lite '<case ID>'`. Keep the quotes to prevent shell expansion. For MCP, use `ascendo:run_suite`.
10. **Verify the premise.** For a Case with `after`, read the earlier replies of a few Runs as the Conversation guide of `Skill(ascendo-glossary)` describes. Report any unsupported premise by Case ID, Agent Runtime, and Condition.
11. **Check that the Case discriminates.** A Target should score low in the Baseline Runs and high in the Plugin Runs. A Canary should pass every Plugin Run. Its Baseline Runs start only after a Canary loses credit or when its own Grader requirement reads the Baseline. If the scores look different, find out why with `Skill(ascendo-triage-report)`.
