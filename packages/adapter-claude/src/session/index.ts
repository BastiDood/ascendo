import { randomUUID } from 'node:crypto';
import { addAbortListener } from 'node:events';
import { mkdir, open, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import {
	query,
	type HookInput,
	type HookJSONOutput,
	type Options,
	type PermissionMode,
	type SDKMessage,
	type SDKUserMessage,
	type UserPromptExpansionHookInput,
} from '@anthropic-ai/claude-agent-sdk';
import { redact } from '@ascendo/adapter/redact';
import type { LoadedPlugin, RateLimit, Spell, Totals } from '@ascendo/core/harness';
import type { Except, JsonObject } from 'type-fest';

import { credentialEnvironment, secretOf, type Credentials } from '#credentials.ts';
import { checkTools, Overrides, type ClaudeSettings } from '#settings.ts';

import { isolationOf, type Machine, type SessionIsolation } from './isolation.ts';
import { checkLoaded, localPlugins, marketplaceSettings } from './plugins.ts';
import { SessionRecord, type RecordedSession } from './record.ts';
import { rateLimitOf, reportedTotals } from './result.ts';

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
	/** The shell commands, the hooks, and the MCP servers of a session get no credential. */
	CLAUDE_CODE_SUBPROCESS_ENV_SCRUB: '1',
};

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
	/** Claude reads it after the prompt. It changes nothing before the prompt. */
	readonly context?: string;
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
		signal,
		sandbox: { machine },
	} = input;
	signal.throwIfAborted();
	const isolation = isolationOf(machine, input);
	const abortController = new AbortController();
	using _ = addAbortListener(signal, () => abortController.abort(signal.reason));
	return await streamSession(abortController, isolation, input);
}

async function streamSession(
	abortController: AbortController,
	isolation: SessionIsolation,
	input: SessionOptions,
) {
	const {
		prompt,
		options,
		sandbox: { credentials, onRateLimit },
		home,
		temp,
		signal,
		raw,
		onTotals,
	} = input;
	const agent = input.kind === 'agent';
	const plugins = agent ? input.plugins : [];
	const permissionMode = agent ? 'auto' : 'dontAsk';

	const config = configOf(home);
	const directories = [dirname(raw), config];
	await Promise.all(directories.map(async path => await mkdir(path, { recursive: true })));

	// A rerun of the entry replaces its log. Append mode, so that a hook and the message loop never
	// overwrite each other's lines.
	await writeFile(raw, '');
	await using handle = await open(raw, 'a');
	const secret = secretOf(credentials);

	const uuid = randomUUID();
	const record = new SessionRecord(uuid);
	const expansions: UserPromptExpansionHookInput[] = [];
	const observe = {
		hooks: [recordExpansion.bind(null, log, expansions)],
	};
	const watch = { hooks: [recordStart.bind(null, record)] };
	const typed = {
		type: 'user',
		// The history then names the prompt with the same ID.
		uuid,
		message: { role: 'user', content: prompt },
		parent_tool_use_id: null,
	} satisfies SDKUserMessage;
	const ready = Promise.withResolvers<PermissionMode>();
	// A failure before the first message must also end the process.
	await using session = query({
		prompt: promptAfter(ready.promise, typed),
		options: {
			...options,
			abortController,
			hooks: {
				UserPromptExpansion: [observe],
				SubagentStart: [watch],
				...contextHooks(input),
			},
			env: {
				...credentialEnvironment(credentials),
				...HARNESS_SWITCHES,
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

	try {
		// The scrub starts every session in the default mode, whatever the options name.
		await session.setPermissionMode(permissionMode);
		// The stream never returns the prompt.
		await log({
			...typed,
			origin: { kind: 'human' },
			timestamp: new Date().toISOString(),
		});
		ready.resolve(permissionMode);

		for await (const message of session) {
			record.observe(message);
			await log(message);

			switch (message.type) {
				case 'system':
					if (message.subtype === 'init') {
						checkLoaded(plugins, message);
						if (agent) checkTools(options, message.tools);
					}
					break;
				case 'result':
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
		if (!record.finished && !signal.aborted) throw error;
	}

	async function log(entry: SDKMessage | SDKUserMessage | HookEntry) {
		await handle.write(`${redact(JSON.stringify(entry), secret)}\n`);
	}

	// A stop that lands while the stream closes after the result keeps the finished session.
	if (!record.finished) signal.throwIfAborted();

	return { ...record.session, expansions } satisfies SessionResult;
}

/** `CLAUDE_CONFIG_DIR` of a session: `.claude/` in its home, which matches the machine of a user. */
export function configOf(home: string) {
	return join(home, '.claude');
}

/** The recorded history stays the same. New facts thus come with the prompt. */
function contextHooks(input: SessionOptions): Options['hooks'] {
	if (input.kind === 'judge' || typeof input.context === 'undefined') return {};

	const output = {
		hookSpecificOutput: {
			hookEventName: 'UserPromptSubmit',
			additionalContext: input.context,
		},
	} satisfies HookJSONOutput;
	return { UserPromptSubmit: [{ hooks: [async () => await Promise.resolve(output)] }] };
}

/** Holds the prompt back until the session is ready for it. */
async function* promptAfter(ready: Promise<PermissionMode>, message: SDKUserMessage) {
	await ready;
	yield message;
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

/** Only the hook names the agents of a workflow. */
async function recordStart(record: SessionRecord, input: HookInput) {
	if (input.hook_event_name === 'SubagentStart') {
		record.start({ id: input.agent_id, type: input.agent_type });
	}

	return await Promise.resolve({});
}

interface HookEntry {
	readonly type: 'hook';
	readonly input: UserPromptExpansionHookInput;
}

export interface SessionResult extends RecordedSession {
	readonly expansions: readonly UserPromptExpansionHookInput[];
}
