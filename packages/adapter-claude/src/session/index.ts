import { mkdir, open, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import {
	query,
	type HookInput,
	type Options,
	type PermissionMode,
	type SDKMessage,
	type SDKResultMessage,
	type SDKSystemMessage,
	type SDKUserMessage,
	type UserPromptExpansionHookInput,
} from '@anthropic-ai/claude-agent-sdk';
import { redact } from '@ascendo/adapter/redact';
import type {
	HarnessDescription,
	LoadedPlugin,
	RateLimit,
	Spell,
	Totals,
} from '@ascendo/core/harness';
import type { Except, JsonObject, Writable } from 'type-fest';

import { credentialEnvironment, secretOf, type Credentials } from '#credentials.ts';
import { checkTools, Overrides, type ClaudeSettings } from '#settings.ts';

import { isolationOf, type Machine } from './isolation.ts';
import { checkLoaded, localPlugins, marketplaceSettings } from './plugins.ts';
import { describeSession, rateLimitOf, reportedTotals } from './result.ts';

type Isolation =
	| 'abortController'
	| 'env'
	| 'hooks'
	| 'permissionMode'
	| 'persistSession'
	| 'plugins'
	| 'settingSources'
	| 'settings'
	| 'strictMcpConfig';

/**
 * Switches of the harness that would otherwise vary a run by something other than the case: feature
 * flags fetched from the network can pick another system prompt variant, a refusal can switch the
 * session to a model that the settings do not name, a small-model request names each session, and a
 * marketplace can install after the session starts.
 */
const HARNESS_SWITCHES = {
	CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
	CLAUDE_CODE_DISABLE_REFUSAL_FALLBACK: '1',
	CLAUDE_CODE_DISABLE_TERMINAL_TITLE: '1',
	CLAUDE_CODE_SYNC_PLUGIN_INSTALL: '1',
};

/** The shell commands, the hooks, and the MCP servers of a session get no credential. */
const CREDENTIAL_SCRUB = { CLAUDE_CODE_SUBPROCESS_ENV_SCRUB: '1' };

/** What every session of the invocation shares. */
export interface Sandbox {
	readonly credentials: Credentials;
	/** After a rejection, no session of the invocation can succeed. */
	readonly onRateLimit: (limit: RateLimit) => void;
	/** What every session of the harness starts from, which the overrides of a session change. */
	readonly settings: ClaudeSettings;
	/** The spellings of a path on this machine, which a recording leaves out and restores. */
	readonly spell: Spell;
	readonly machine: Machine;
}

/** The settings of one session: the settings of the harness, then the overrides that `Overrides` checked. */
export function sessionSettings({ settings }: Pick<Sandbox, 'settings'>, overrides: JsonObject) {
	return { ...settings, ...Overrides.parse(overrides) };
}

/**
 * `CLAUDE_CODE_PROJECT_DIR_NAME` of every session. Each session has a config directory of its own
 * so that one name never collides and the session file of a recording sits at a known path.
 */
export const PROJECT = 'session';

interface QueryOptions extends Except<Options, Isolation> {
	cwd: string;
}

export type SessionOptions = AgentSession | JudgeSession;

interface AgentSession extends CommonOptions {
	readonly kind: 'agent';
	readonly state: string;
	readonly plugins: readonly LoadedPlugin[];
	readonly allowedDomains?: ClaudeSettings['allowedDomains'];
}

interface JudgeSession extends CommonOptions {
	readonly kind: 'judge';
}

interface CommonOptions {
	readonly prompt: string;
	readonly options: QueryOptions;
	readonly sandbox: Sandbox;
	/** `HOME` and `USERPROFILE`, so that `~` in a session never reaches the profile of the user. */
	readonly home: string;
	readonly temp: string;
	/**
	 * Receives the totals of the result as it arrives and before anything after the session can
	 * fail.
	 */
	readonly onTotals: (totals: Totals) => void;
	readonly signal: AbortSignal;
	/**
	 * Each message is written as it arrives, so that a session that crashes still leaves its
	 * messages. The message stream does not show a slash command that the harness expands. Each one
	 * is written as `{ "type": "hook", "input": ... }`.
	 */
	readonly raw: string;
}

export async function runSession(input: SessionOptions) {
	const {
		prompt,
		options,
		sandbox: { credentials, onRateLimit, machine },
		home,
		temp,
		signal,
		raw,
		onTotals,
	} = input;
	const agent = input.kind === 'agent';
	const plugins = agent ? input.plugins : [];
	const permissionMode = agent ? 'auto' : 'dontAsk';

	// The SDK takes a controller instead of a signal and aborts it when the session closes, which
	// also removes this listener.
	signal.throwIfAborted();
	// oxlint-disable-next-line slopstopper/no-premature-declaration -- Reject unsupported sandbox settings before opening the log or registering listeners.
	const isolation = isolationOf(machine, input);
	const abortController = new AbortController();
	signal.addEventListener('abort', () => abortController.abort(signal.reason), {
		once: true,
		signal: abortController.signal,
	});

	const config = configOf(home);
	const directories = [dirname(raw), config];
	await Promise.all(directories.map(async path => await mkdir(path, { recursive: true })));

	// A rerun of the entry replaces its log. Append mode, so that a hook and the message loop never
	// overwrite each other's lines.
	await writeFile(raw, '');
	await using handle = await open(raw, 'a');
	const secret = secretOf(credentials);

	const expansions: UserPromptExpansionHookInput[] = [];
	const observe = {
		hooks: [async (input: HookInput) => await recordExpansion(log, expansions, input)],
	};
	const ready = Promise.withResolvers<PermissionMode>();
	const session = query({
		prompt: promptAfter(ready.promise, prompt),
		options: {
			...options,
			abortController,
			hooks: { UserPromptExpansion: [observe] },
			env: {
				...credentialEnvironment(credentials),
				...HARNESS_SWITCHES,
				...CREDENTIAL_SCRUB,
				CLAUDE_CONFIG_DIR: config,
				CLAUDE_CODE_PROJECT_DIR_NAME: PROJECT,
				HOME: home,
				USERPROFILE: home,
				TMPDIR: temp,
				TMP: temp,
				TEMP: temp,
				CLAUDE_CODE_TMPDIR: temp,
			},
			plugins: localPlugins(plugins),
			settings: {
				...marketplaceSettings(plugins),
				...isolation,
				autoMemoryEnabled: false,
				disableBundledSkills: true,
			},
			settingSources: [],
			// Over stdin, so that the settings stay off the command line. The first request waits for them.
			settingsDelivery: 'initialize',
			persistSession: agent,
			strictMcpConfig: true,
		},
	});

	const messages: SDKMessage[] = [];
	let init: SDKSystemMessage | undefined;
	let result: SDKResultMessage | undefined;
	try {
		// The scrub starts every session in the default mode, whatever the options name.
		await session.setPermissionMode(permissionMode);
		ready.resolve(permissionMode);

		for await (const message of session) {
			messages.push(message);
			await log(message);

			switch (message.type) {
				case 'system':
					if (message.subtype === 'init') {
						checkLoaded(plugins, message);
						if (agent) checkTools(options, message.tools);
						init = message;
					}
					break;
				case 'result':
					result = message;
					onTotals(reportedTotals(message));
					break;
				case 'rate_limit_event':
					if (message.rate_limit_info.status === 'rejected') {
						onRateLimit(rateLimitOf(message.rate_limit_info));
					}
					break;
				case 'assistant':
				case 'auth_status':
				case 'conversation_reset':
				case 'prompt_suggestion':
				case 'stream_event':
				case 'tool_progress':
				case 'tool_use_summary':
				case 'user':
					break;
			}
		}
	} catch (error) {
		// The SDK throws after an error result, which already records the failure. It also throws
		// after an abort. The check below throws the reason of the abort instead.
		if (typeof result === 'undefined' && !signal.aborted) throw error;
	}

	async function log(entry: SDKMessage | HookEntry) {
		await handle.write(`${redact(JSON.stringify(entry), secret)}\n`);
	}

	// A stop that lands while the stream closes after the result keeps the finished session.
	if (typeof result === 'undefined') signal.throwIfAborted();

	const observed: Writable<SessionResult> = {
		messages,
		expansions,
		init,
		result,
		description: describeSession({ init, result }),
	};
	if (typeof result !== 'undefined') observed.totals = reportedTotals(result);
	return observed;
}

/** `CLAUDE_CONFIG_DIR` of a session: `.claude/` in its home, which matches the machine of a user. */
export function configOf(home: string) {
	return join(home, '.claude');
}

/** Holds the prompt back until the session is ready for it. */
async function* promptAfter(ready: Promise<PermissionMode>, prompt: string) {
	await ready;
	yield {
		type: 'user',
		message: { role: 'user', content: prompt },
		parent_tool_use_id: null,
	} satisfies SDKUserMessage;
}

/** The hook answers nothing, so that the hooks of the plugin decide as they would without it. */
async function recordExpansion(
	log: (entry: HookEntry) => Promise<void>,
	expansions: UserPromptExpansionHookInput[],
	input: HookInput,
) {
	if (input.hook_event_name === 'UserPromptExpansion') {
		expansions.push(input);
		await log({ type: 'hook', input });
	}

	return {};
}

interface HookEntry {
	readonly type: 'hook';
	readonly input: UserPromptExpansionHookInput;
}

export interface SessionResult {
	readonly messages: readonly SDKMessage[];
	readonly expansions: readonly UserPromptExpansionHookInput[];
	readonly init: SDKSystemMessage | undefined;
	readonly result: SDKResultMessage | undefined;
	readonly description: HarnessDescription;
	/** What the result reported in total; absent without a result. */
	readonly totals?: Totals;
}
