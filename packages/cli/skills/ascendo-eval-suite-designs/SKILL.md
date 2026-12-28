---
name: ascendo-eval-suite-designs
description: Ascendo Suite design for discrimination and decisive Verdicts. Use when planning, writing, or reviewing Cases and Graders or when deciding how many Cases a Suite needs.
---

# Eval Suite Designs

Load `Skill(ascendo-glossary)` for the terms and the formulas.

For each Case, Ascendo subtracts the mean Run Score without your plugin from the one with it. The Verdict of a Role rests on evidence about these differences across its Cases. Every Case counts the same. Targets and Canaries get separate Verdicts because they ask different questions:

- **Targets** show what your plugin adds. They get `IMPROVED` only when the Suite proves a higher average score with the plugin.
- **Canaries** show what your plugin costs. They get `SUSTAINED` when the Suite proves that any loss stays below 0.1.

You need both. A plugin can improve every Target and still make the agent worse at tasks outside its scope. A good Suite has about 20 Targets and 40 Canaries, each a Root Case where possible. Ascendo adds no Sessions or settings to rescue a weak Suite.

## Strategies

1. **Discrimination.** Only what your plugin adds may move the score. A Target needs the plugin to pass. A Canary passes without it.
   - [Choose Roles, write prompts, declare Triggers, and handle a Saturated Target.](./references/roles.md)
   - [Grade the final state with checks that both sides can pass.](./references/grading.md)
   - [Decide whether a Case needs several messages and which Graders end the Conversation with `blockOnFailure`.](./references/conversations.md)
2. **Decisiveness.** The Suite must hold enough evidence to reach a Verdict. More Root Cases help more than more Attempts.
   - [Count Root Cases, keep Canaries reliable, and keep Runs from erroring.](./references/case-count.md)

If you are tuning a skill against the same Cases, use `Skill(ascendo-reuse-friendly-plugin-layouts)` to check whether the edit works on an unseen variant.
