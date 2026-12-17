# Roles and Prompts

1. **Choose Roles before each evaluation.** Keep them fixed when interpreting its report. Choose Canaries for behavior the agent reliably gets right without your plugin.
2. **Leave room for your plugin to help.** Ascendo flags a Target `SATURATED` when it already scores 0.9 or more without your plugin. Its difference is near 0 and lowers the Target average. So does a Target that fails even with the plugin. Write each prompt so that it depends on the knowledge, convention, or procedure you are adding.
3. **Write prompts as your users would.** A prompt that invokes a skill by name tests the skill. It does not test whether the agent finds the skill on its own. Each Agent Runtime spells such an invocation differently. `Skill(ascendo-glossary)` gives the spelling for each one. Set `harness` on such a Case to the Agent Runtime whose spelling it uses.
4. **Write Canaries near the scope of your plugin.** A good Canary resembles what a skill describes but does not need that skill. Another kind is a task that a hook or an Always-Loaded File could change. A Canary that nothing in your plugin can affect costs Runs and tells you nothing.

## When a Target Is Saturated

1. Use `asc run full --refresh baseline` with the Case glob to check whether the Baseline mean Run Score stays at or above 0.9 on fresh Runs.
2. If saturation holds and the behavior is worth preserving, set `role: canary` in the original `+prompt.md` for the next evaluation. Add a harder Target that needs what the plugin provides.
3. Fix the Roles before you run `asc run full --refresh all` on the whole revised Suite. Changing a Role leaves stored Sessions valid. Reusing the Runs that guided the choice can overstate the gain on the remaining Targets if their Baseline scores were low by chance.
