import { BUILTIN_TOOL_NAMES, type Options } from '@anthropic-ai/claude-agent-sdk';
import { AscendoError } from '@ascendo/core';
import type { SetRequired, Writable } from 'type-fest';
import { z } from 'zod';

import { canonicalToolName } from './inputs.ts';

const Count = z.int().min(1);

const Thinking = z.discriminatedUnion('type', [
	z.strictObject({ type: z.literal('adaptive') }),
	z.strictObject({ type: z.literal('disabled') }),
	z.strictObject({ type: z.literal('enabled'), budgetTokens: Count.exactOptional() }),
]);

const Effort = z.enum(['low', 'medium', 'high', 'xhigh', 'max']);

type VoteOverrides = z.infer<typeof VoteOverrides>;
/** Judge front matter can override only the model and budget settings. */
export const VoteOverrides = z.strictObject({
	/** Model ID or alias. */
	model: z.string().exactOptional(),
	effort: Effort.exactOptional(),
	thinking: Thinking.exactOptional(),
	maxTurns: Count.exactOptional(),
	maxBudgetUsd: z.number().positive().exactOptional(),
});

const Builtins = z.array(z.enum(BUILTIN_TOOL_NAMES));

type ClaudeOverrides = z.infer<typeof Overrides>;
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
export type ClaudeVoteSettings = SetRequired<VoteOverrides, 'model' | 'effort'>;

export type ConfigurationInput = z.input<typeof Configuration>;
export type Configuration = z.infer<typeof Configuration>;
/** Settings that only the Harness can supply stay out of front matter. */
export const Configuration = z.strictObject({
	...Overrides.shape,
	/** Extra Sessions per Vote after invalid output. Defaults to `1`. Set `0` to disable retries. */
	maxJudgeVoteRetries: z.int().nonnegative().default(1),
	/**
	 * Strip credentials from subprocess environments. Off by default.
	 * Plugin hooks can inherit `ANTHROPIC_API_KEY` when off.
	 * On Linux the scrub can create empty Workspace files.
	 */
	experimentalEnvScrubbing: z.boolean().default(false),
});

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

export class ToolSelectionError extends AscendoError {
	override readonly name = 'ToolSelectionError';
	readonly tool: string;
	readonly reason: 'missing' | 'unlisted' | 'excluded';

	constructor(reason: ToolSelectionError['reason'], tool: string) {
		super(
			reason === 'missing'
				? `Claude Code did not expose the requested tool \`${tool}\`.`
				: `Claude Code exposed the ${reason} tool \`${tool}\`.`,
		);
		this.tool = tool;
		this.reason = reason;
	}
}

/** A listed name can still be unavailable on this platform or model. */
export function checkTools(
	{ tools, disallowedTools }: Pick<Options, 'tools' | 'disallowedTools'>,
	available: readonly string[],
) {
	if (Array.isArray(tools)) {
		const missing = tools.find(name => !hasTool(available, name));
		if (typeof missing !== 'undefined') {
			throw new ToolSelectionError('missing', missing);
		}

		const extra = available.find(name => !name.startsWith('mcp__') && !hasTool(tools, name));
		if (typeof extra !== 'undefined') {
			throw new ToolSelectionError('unlisted', extra);
		}
	}

	const unexpected = disallowedTools?.find(name => hasTool(available, name));
	if (typeof unexpected !== 'undefined') {
		throw new ToolSelectionError('excluded', unexpected);
	}
}

/** Compare canonical names but keep the original names for errors. */
function hasTool(names: readonly string[], name: string) {
	const canonical = canonicalToolName(name);
	return names.some(candidate => canonicalToolName(candidate) === canonical);
}
