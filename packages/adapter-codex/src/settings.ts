import { z } from 'zod';

/** The reasoning efforts that the Codex SDK accepts; a model advertises the ones it supports. */
const Effort = z.enum(['minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra']);

/** Votes share the model settings only. */
export const VoteOverrides = z.strictObject({
	/** A model of the Codex model catalog, such as `gpt-6-luna`. */
	model: z.string().exactOptional(),
	effort: Effort.exactOptional(),
});

export const Overrides = z.strictObject({
	...VoteOverrides.shape,
	/** Exact hosts for sandboxed commands. A Case or Turn replaces the entire list. */
	allowedDomains: z.array(z.hostname().toLowerCase()).exactOptional(),
	/** Hosted web access. This never grants shell network access. */
	webSearchMode: z.enum(['disabled', 'cached', 'indexed', 'live']).exactOptional(),
	/** Expose the native shell tools when supported by the model. */
	shellTool: z.boolean().exactOptional(),
	/** Expose the native tool for viewing local images. */
	viewImage: z.boolean().exactOptional(),
	/** Expose the native plan update tool. */
	updatePlan: z.boolean().exactOptional(),
});

export const Settings = z.strictObject({ ...Overrides.shape, model: z.string() });

export type CodexSettings = z.infer<typeof Settings>;
