import type { SetRequired } from 'type-fest';
import { z } from 'zod';

/** The reasoning efforts that the Codex SDK accepts; a model advertises the ones it supports. */
const Effort = z.enum(['minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra']);

type VoteOverrides = z.infer<typeof VoteOverrides>;
/** Votes share the model settings only. */
export const VoteOverrides = z.strictObject({
	/** A model of the Codex model catalog, such as `gpt-6-luna`. */
	model: z.string().exactOptional(),
	effort: Effort.exactOptional(),
});

export type CodexOverrides = z.infer<typeof Overrides>;
export const Overrides = z.strictObject({
	...VoteOverrides.shape,
	/** Sandboxed commands default to offline. Use `null` to lift the Harness host restriction. */
	allowedDomains: z
		.array(z.hostname().toLowerCase())
		.transform(hosts => (hosts.length < 2 ? hosts : new Set(hosts).values().toArray().sort()))
		.nullable()
		.exactOptional(),
	/** Hosted web access. This never grants shell network access. */
	webSearchMode: z.enum(['disabled', 'cached', 'indexed', 'live']).exactOptional(),
	/** Expose the native shell tools when supported by the model. */
	shellTool: z.boolean().exactOptional(),
	/** Expose the native tool for viewing local images. */
	viewImage: z.boolean().exactOptional(),
	/** Expose the native plan update tool. */
	updatePlan: z.boolean().exactOptional(),
});

export type CodexSettings = SetRequired<CodexOverrides, 'model' | 'effort'>;
export type CodexVoteSettings = SetRequired<VoteOverrides, 'model' | 'effort'>;
