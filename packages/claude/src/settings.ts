import { z } from 'zod';

const Count = z.int().min(1);

const Thinking = z.discriminatedUnion('type', [
	z.strictObject({ type: z.literal('adaptive') }),
	z.strictObject({ type: z.literal('disabled') }),
	z.strictObject({ type: z.literal('enabled'), budgetTokens: Count.exactOptional() }),
]);

const Effort = z.enum(['low', 'medium', 'high', 'xhigh', 'max']);

/** What the `claude:` section of a front matter can set; each key applies on top of the settings of the harness. */
export const Overrides = z.strictObject({
	/** Model ID or alias. */
	model: z.string().exactOptional(),
	effort: Effort.exactOptional(),
	thinking: Thinking.exactOptional(),
	maxTurns: Count.exactOptional(),
	maxBudgetUsd: z.number().positive().exactOptional(),
});

/** The settings that every session of the harness starts from. */
export const Settings = Overrides.extend({ model: z.string() });

export type ClaudeSettings = z.infer<typeof Settings>;
