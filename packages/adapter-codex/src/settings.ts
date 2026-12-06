import { z } from 'zod';

/** The reasoning efforts that the Codex SDK accepts; a model advertises the ones it supports. */
const Effort = z.enum(['minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra']);

/** What the `codex:` section of a front matter can set; each key applies on top of the settings of the harness. */
export const Overrides = z.strictObject({
	/** A model of the Codex model catalog, such as `gpt-6-luna`. */
	model: z.string().exactOptional(),
	effort: Effort.exactOptional(),
});

/** The settings that every session of the harness starts from. */
export const Settings = Overrides.extend({ model: z.string() });

export type CodexSettings = z.infer<typeof Settings>;
