import { BUILTIN_TOOL_NAMES, type Options } from '@anthropic-ai/claude-agent-sdk';
import { AscendoError } from '@ascendo/core';
import type { SetRequired, Writable } from 'type-fest';
import { z } from 'zod';

const Count = z.int().min(1);

const Thinking = z.discriminatedUnion('type', [
	z.strictObject({ type: z.literal('adaptive') }),
	z.strictObject({ type: z.literal('disabled') }),
	z.strictObject({ type: z.literal('enabled'), budgetTokens: Count.exactOptional() }),
]);

const Effort = z.enum(['low', 'medium', 'high', 'xhigh', 'max']);

export type ClaudeVoteSettings = SetRequired<z.infer<typeof VoteOverrides>, 'model' | 'effort'>;
/** Votes share the model and budget settings only. */
export const VoteOverrides = z.strictObject({
	/** Model ID or alias. */
	model: z.string().exactOptional(),
	effort: Effort.exactOptional(),
	thinking: Thinking.exactOptional(),
	maxTurns: Count.exactOptional(),
	maxBudgetUsd: z.number().positive().exactOptional(),
});

const Builtins = z.array(z.enum(BUILTIN_TOOL_NAMES));

export type ClaudeOverrides = z.infer<typeof Overrides>;
/** One override replaces the whole selection. Only bare built-in names can reach the SDK. */
export const Overrides = z.strictObject({
	...VoteOverrides.shape,
	/** Sandboxed commands default to offline. Use `null` to lift the Harness host restriction. */
	allowedDomains: z
		.array(z.hostname().toLowerCase())
		.transform(hosts => (hosts.length < 2 ? hosts : new Set(hosts).values().toArray().sort()))
		.nullable()
		.exactOptional(),
	/** Select built-ins without pre-approving calls. An empty list removes all built-ins. */
	tools: z
		.union([Builtins, z.literal('default'), z.strictObject({ except: Builtins })])
		.exactOptional(),
});

export type ClaudeSettings = SetRequired<ClaudeOverrides, 'model' | 'effort'>;

interface AgentOptions
	extends ClaudeVoteSettings, Writable<Pick<Options, 'tools' | 'disallowedTools'>> {}

/** Leave the SDK defaults intact unless the session selects or excludes built-ins. */
export function agentOptions({ tools, allowedDomains: _, ...model }: ClaudeSettings) {
	const options: AgentOptions = model;

	if (typeof tools === 'undefined' || tools === 'default') return options;
	if (Array.isArray(tools)) options.tools = tools;
	else options.disallowedTools = tools.except;
	return options;
}

/** A listed name can still be unavailable on this platform or model. */
export function checkTools(
	{ tools, disallowedTools }: Pick<Options, 'tools' | 'disallowedTools'>,
	available: readonly string[],
) {
	if (Array.isArray(tools)) {
		const missing = tools.find(name => !hasTool(available, name));
		if (typeof missing !== 'undefined') {
			throw new AscendoError(`Claude Code did not expose the requested tool \`${missing}\`.`);
		}

		const extra = available.find(name => !name.startsWith('mcp__') && !hasTool(tools, name));
		if (typeof extra !== 'undefined') {
			throw new AscendoError(`Claude Code exposed the unlisted tool \`${extra}\`.`);
		}
	}

	const unexpected = disallowedTools?.find(name => hasTool(available, name));
	if (typeof unexpected !== 'undefined') {
		throw new AscendoError(`Claude Code exposed the excluded tool \`${unexpected}\`.`);
	}
}

/** Claude Code can report `Agent` as `Task` in `system:init`. Keep the original names for errors. */
function hasTool(names: readonly string[], name: string) {
	if (names.includes(name)) return true;
	switch (name) {
		case 'Agent':
			return names.includes('Task');
		case 'Task':
			return names.includes('Agent');
	}
	return false;
}
