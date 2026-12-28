# Roles and Prompts

1. **Choose Roles before each evaluation.** Keep them fixed when interpreting its report. Choose Canaries for behavior the agent reliably gets right without your plugin.
2. **Leave room for your plugin to help.** A Saturated Target passes every Run with and without the plugin. Its difference is 0 and lowers the Target average. So does a Target that fails even with the plugin. Write each prompt so that it depends on the knowledge, convention, or procedure you are adding.
3. **Write prompts as your users would. Never name the skill.** The agent must find the skill through its `description`. A prompt that names the skill hides a weak `description`. List the skill under `triggers` instead. The report shows how often it fired. The only exception is a skill that only the user can start. The syntax differs between Agent Runtimes (see `Skill(ascendo-glossary)`). Such a Case tests nothing on the others.
4. **Write Canaries near the scope of your plugin.** A good Canary resembles what a skill describes but does not need that skill. Another kind is a task that a hook or an Always-Loaded File could change. A Canary that nothing in your plugin can affect costs Runs and tells you nothing.

5. **Declare `triggers`.** List on each Case the skills and agents of the plugin that its prompt should fire. Under `files`, list the reference files that the agent should open. An edit of a declared one always reruns the Case. Without the declaration, a file that only some Runs use can be missed after an edit. The report shows whether the agent opened each file and which others it opened.

## When a Target Is Saturated

The report flags it as `SATURATED` with its Run counts. The flag changes no Verdict and no exit code. The Case still lowers the reported mean gain and costs Sessions in both Conditions. Set `role: canary` in its `+prompt.md`. Then add a harder Target that needs what the plugin provides. A change of `role` starts new Sessions for that Case and the Cases after it.

| Baseline | Plugin | Guidance                                                                                        |
| -------- | ------ | ----------------------------------------------------------------------------------------------- |
| Passes   | Passes | Make it a Canary. Add a harder Target.                                                          |
| Fails    | Passes | Keep it as a Target. A Canary could not show that the plugin stopped helping. A Pin shows that. |
| Passes   | Fails  | Keep it as a Target. Fix the plugin first.                                                      |
| Mixed    | Any    | Keep it as a Target. A flaky Canary hides a real loss.                                          |
