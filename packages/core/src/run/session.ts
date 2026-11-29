import { mkdir, open, writeFile, type FileHandle } from 'node:fs/promises';
import { dirname } from 'node:path';

import {
	query,
	type HookInput,
	type Options,
	type SDKMessage,
	type SDKRateLimitInfo,
	type SDKResultMessage,
	type SDKSystemMessage,
	type UserPromptExpansionHookInput,
} from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';

import { credentialEnvironment, type Credentials } from './credentials.ts';
import type { Ledger } from './ledger.ts';

export type SessionKind = 'agent' | 'judge' | 'recording';

type Isolation =
	| 'abortController'
	| 'env'
	| 'hooks'
	| 'persistSession'
	| 'settingSources'
	| 'settings'
	| 'strictMcpConfig';

/** Sessions share these instead of the configuration of the user, so that no run depends on the machine. */
export interface Sandbox {
	readonly credentials: Credentials;
	/** `CLAUDE_CONFIG_DIR`: a temporary directory of the invocation. */
	readonly config: string;
	readonly ledger: Ledger;
	/** After a rejection, no session of the invocation can succeed. */
	readonly onRateLimit: (info: SDKRateLimitInfo) => void;
}

export interface SessionOptions {
	readonly prompt: string;
	readonly options: Omit<Options, Isolation>;
	readonly sandbox: Sandbox;
	readonly kind: SessionKind;
	/** `CLAUDE_CODE_PROJECT_DIR_NAME`, unique to the session, so that session files never collide. */
	readonly project: string;
	readonly signal: AbortSignal;
	/**
	 * Each message is written as it arrives, so that a session that crashes still leaves its
	 * messages. Each slash command that the harness expands is written as
	 * `{ "type": "hook", "input": … }`, because the message stream does not show it.
	 */
	readonly raw: string;
}

export async function runSession({
	prompt,
	options,
	sandbox: { credentials, config, ledger, onRateLimit },
	kind,
	project,
	signal,
	raw,
}: SessionOptions) {
	// The SDK takes a controller instead of a signal and aborts it when the session closes, which
	// also removes this listener.
	signal.throwIfAborted();
	const abortController = new AbortController();
	signal.addEventListener('abort', () => abortController.abort(signal.reason), {
		once: true,
		signal: abortController.signal,
	});

	// A rerun of the entry replaces its log. Append mode, so that a hook and the message loop never
	// overwrite each other's lines.
	await mkdir(dirname(raw), { recursive: true });
	await writeFile(raw, '');
	await using handle = await open(raw, 'a');
	const expansions: UserPromptExpansionHookInput[] = [];
	const observe = {
		hooks: [async (input: HookInput) => await recordExpansion(handle, expansions, input)],
	};
	const session = query({
		prompt,
		options: {
			...options,
			abortController,
			hooks: { UserPromptExpansion: [observe] },
			env: {
				...credentialEnvironment(credentials),
				CLAUDE_CONFIG_DIR: config,
				CLAUDE_CODE_PROJECT_DIR_NAME: project,
			},
			settings: { autoMemoryEnabled: false, disableBundledSkills: true },
			settingSources: [],
			// Only a recorded turn keeps its session file, which later runs resume.
			persistSession: kind === 'recording',
			strictMcpConfig: true,
		},
	});

	const messages: SDKMessage[] = [];
	let init: SDKSystemMessage | undefined;
	let result: SDKResultMessage | undefined;
	try {
		for await (const message of session) {
			messages.push(message);
			await handle.write(`${JSON.stringify(message)}\n`);
			if (message.type === 'system' && message.subtype === 'init') init = message;
			if (message.type === 'result') result = message;
			if (
				message.type === 'rate_limit_event' &&
				message.rate_limit_info.status === 'rejected'
			) {
				onRateLimit(message.rate_limit_info);
			}
		}
	} catch (error) {
		// The SDK throws after an error result, which already records the failure, and after an
		// abort, whose reason the check below throws instead.
		if (typeof result === 'undefined' && !signal.aborted) throw error;
	}

	// A stop that lands after the result, while the stream closes, keeps the finished session.
	if (typeof result === 'undefined') signal.throwIfAborted();
	else ledger.add(kind, result.total_cost_usd);

	return { messages, expansions, init, result } satisfies SessionResult;
}

export interface SessionResult {
	readonly messages: readonly SDKMessage[];
	readonly expansions: readonly UserPromptExpansionHookInput[];
	readonly init: SDKSystemMessage | undefined;
	readonly result: SDKResultMessage | undefined;
}

/** The hook answers nothing, so that the hooks of the plugin decide as they would without it. */
async function recordExpansion(
	raw: FileHandle,
	expansions: UserPromptExpansionHookInput[],
	input: HookInput,
) {
	if (input.hook_event_name === 'UserPromptExpansion') {
		expansions.push(input);
		await raw.write(`${JSON.stringify({ type: 'hook', input })}\n`);
	}

	return {};
}

/** The tokens of one model, so that the cache reads and writes of a session can be measured. */
const TokenUsage = z.strictObject({
	inputTokens: z.number(),
	outputTokens: z.number(),
	cacheReadInputTokens: z.number(),
	cacheCreationInputTokens: z.number(),
});

// Plain strings, because a cached session outlives the SDK version whose unions narrow them.
export const SessionDescription = z.strictObject({
	model: z.string().exactOptional(),
	apiKeySource: z.string().exactOptional(),
	claudeCodeVersion: z.string().exactOptional(),
	permissionMode: z.string().exactOptional(),
	skills: z.array(z.string()).exactOptional(),
	outcome: z.string().exactOptional(),
	turns: z.number().exactOptional(),
	durationMs: z.number().exactOptional(),
	costUsd: z.number().exactOptional(),
	/**
	 * The tokens of every model call of the session, by model. A resumed or forked session starts
	 * from the totals that its transcript saved, as `costUsd` does.
	 */
	usage: z.record(z.string(), TokenUsage).exactOptional(),
	errors: z.array(z.string()),
});
export type SessionDescription = z.infer<typeof SessionDescription>;

/** An errored session is graded like a completed one, but no summary counts it. */
export function statusOf({ errors }: SessionDescription) {
	return errors.length === 0 ? 'completed' : 'errored';
}

export function describeSession({ init, result }: SessionResult) {
	const description: SessionDescription = { errors: errorsOf(result) };

	if (typeof init !== 'undefined') {
		description.model = init.model;
		description.apiKeySource = init.apiKeySource;
		description.claudeCodeVersion = init.claude_code_version;
		description.permissionMode = init.permissionMode;
		description.skills = init.skills;
	}

	if (typeof result !== 'undefined') {
		description.outcome = result.subtype;
		description.turns = result.num_turns;
		description.durationMs = result.duration_ms;
		description.costUsd = result.total_cost_usd;
		description.usage = Object.fromEntries(
			Object.entries(result.modelUsage).map(
				([
					model,
					{ inputTokens, outputTokens, cacheReadInputTokens, cacheCreationInputTokens },
				]) => [
					model,
					{ inputTokens, outputTokens, cacheReadInputTokens, cacheCreationInputTokens },
				],
			),
		);
	}

	return description;
}

function errorsOf(result: SDKResultMessage | undefined) {
	if (typeof result === 'undefined') return ['The session ended without a result.'];
	if (result.subtype === 'success') return result.is_error ? [result.result] : [];
	return result.errors;
}
