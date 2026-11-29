import { mkdir, open, writeFile, type FileHandle } from 'node:fs/promises';
import { dirname, join } from 'node:path';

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
import type { HarnessDescription, RateLimit, Totals } from '@ascendo/core/adapter';
import type { JsonObject, Writable } from 'type-fest';

import { credentialEnvironment, type Credentials } from './credentials.ts';
import { Overrides, type ClaudeSettings } from './settings.ts';

type Isolation =
	| 'abortController'
	| 'env'
	| 'hooks'
	| 'persistSession'
	| 'settingSources'
	| 'settings'
	| 'strictMcpConfig';

/**
 * Switches of the harness that would otherwise vary a run by something other than the case: feature
 * flags fetched from the network can pick another system prompt variant, a refusal can switch the
 * session to a model that the settings do not name, and a small-model request names each session.
 */
const HARNESS_SWITCHES = {
	CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
	CLAUDE_CODE_DISABLE_REFUSAL_FALLBACK: '1',
	CLAUDE_CODE_DISABLE_TERMINAL_TITLE: '1',
};

/** What every session of the invocation shares. */
export interface Sandbox {
	readonly credentials: Credentials;
	/** After a rejection, no session of the invocation can succeed. */
	readonly onRateLimit: (limit: RateLimit) => void;
	/** What every session of the harness starts from, which the overrides of a session change. */
	readonly settings: ClaudeSettings;
}

/** The settings of one session: the settings of the harness, then the overrides that `Overrides` checked. */
export function sessionSettings({ settings }: Sandbox, overrides: JsonObject) {
	return { ...settings, ...Overrides.parse(overrides) };
}

/**
 * `CLAUDE_CODE_PROJECT_DIR_NAME` of every session. Each session has a config directory of its own,
 * so that one name never collides and the session file of a recording sits at a known path.
 */
export const PROJECT = 'session';

export interface SessionOptions {
	readonly prompt: string;
	readonly options: Omit<Options, Isolation>;
	readonly sandbox: Sandbox;
	/** `HOME` and `USERPROFILE`, so that `~` in a session never reaches the profile of the user. */
	readonly home: string;
	/** Only a recorded turn keeps its session file, which later runs resume. */
	readonly persist: boolean;
	/** Receives the totals of the result as it arrives, before anything after the session can fail. */
	readonly onTotals: (totals: Totals) => void;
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
	sandbox: { credentials, onRateLimit },
	home,
	persist,
	signal,
	raw,
	onTotals,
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
	const config = configOf(home);
	await Promise.all([
		mkdir(dirname(raw), { recursive: true }),
		mkdir(config, { recursive: true }),
	]);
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
				...HARNESS_SWITCHES,
				CLAUDE_CONFIG_DIR: config,
				CLAUDE_CODE_PROJECT_DIR_NAME: PROJECT,
				HOME: home,
				USERPROFILE: home,
			},
			settings: { autoMemoryEnabled: false, disableBundledSkills: true },
			settingSources: [],
			persistSession: persist,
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
			if (message.type === 'result') {
				result = message;
				onTotals(reportedTotals(message));
			}
			if (
				message.type === 'rate_limit_event' &&
				message.rate_limit_info.status === 'rejected'
			) {
				onRateLimit(rateLimitOf(message.rate_limit_info));
			}
		}
	} catch (error) {
		// The SDK throws after an error result, which already records the failure, and after an
		// abort, whose reason the check below throws instead.
		if (typeof result === 'undefined' && !signal.aborted) throw error;
	}

	// A stop that lands after the result, while the stream closes, keeps the finished session.
	if (typeof result === 'undefined') signal.throwIfAborted();

	return { messages, expansions, init, result } satisfies SessionResult;
}

/** `CLAUDE_CONFIG_DIR` of a session: `.claude/` in its home, as on the machine of a user. */
export function configOf(home: string) {
	return join(home, '.claude');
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

/** The cost and the tokens of the result, which also cover what a resumed transcript carried. */
export function reportedTotals({ total_cost_usd: costUsd, modelUsage }: SDKResultMessage) {
	return {
		costUsd,
		usage: Object.fromEntries(
			Object.entries(modelUsage).map(
				([
					model,
					{ inputTokens, outputTokens, cacheReadInputTokens, cacheCreationInputTokens },
				]) => [
					model,
					{ inputTokens, outputTokens, cacheReadInputTokens, cacheCreationInputTokens },
				],
			),
		),
	} satisfies Totals;
}

export function rateLimitOf({ rateLimitType, resetsAt }: SDKRateLimitInfo) {
	const limit: Writable<RateLimit> = {};
	if (typeof rateLimitType !== 'undefined') limit.limit = rateLimitType;
	// The SDK reports seconds since the epoch.
	if (typeof resetsAt !== 'undefined') {
		limit.resetsAt = Temporal.Instant.fromEpochMilliseconds(resetsAt * 1000).toString();
	}

	return limit;
}

export interface SessionResult {
	readonly messages: readonly SDKMessage[];
	readonly expansions: readonly UserPromptExpansionHookInput[];
	readonly init: SDKSystemMessage | undefined;
	readonly result: SDKResultMessage | undefined;
}

export function describeSession({ init, result }: Pick<SessionResult, 'init' | 'result'>) {
	const description: Writable<HarnessDescription> = { errors: errorsOf(result) };

	if (typeof init !== 'undefined') description.model = init.model;

	if (typeof result !== 'undefined') {
		description.outcome = result.subtype;
		description.turns = result.num_turns;
		description.durationMs = result.duration_ms;
	}

	return description;
}

function errorsOf(result: SDKResultMessage | undefined) {
	if (typeof result === 'undefined') return ['The session ended without a result.'];
	if (result.subtype === 'success') return result.is_error ? [result.result] : [];
	return result.errors;
}
