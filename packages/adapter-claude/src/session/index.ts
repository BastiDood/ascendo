import { randomUUID } from 'node:crypto';
import { addAbortListener } from 'node:events';
import { mkdir, mkdtempDisposable, open, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import {
	query,
	type HookInput,
	type HookJSONOutput,
	type Options,
	type PermissionMode,
	type SDKMessage,
	type SDKUserMessage,
} from '@anthropic-ai/claude-agent-sdk';
import { redact } from '@ascendo/adapter/redact';
import { AscendoError } from '@ascendo/core';
import type { LoadedPlugin, RateLimit, Spell, Totals } from '@ascendo/core/harness';
import type { Except } from 'type-fest';

import { credentialEnvironment, secretOf, type Credentials } from '#credentials.ts';
import { WATCHED } from '#events.ts';
import { checkTools, type ClaudeSettings } from '#settings.ts';

import { isolationOf, type Machine, type SessionIsolation } from './isolation.ts';
import { checkLoaded, localPlugins, marketplaceSettings } from './plugins.ts';
import { SessionRecord } from './record.ts';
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
};

/** What every session of the invocation shares. */
export interface Sandbox {
	readonly directory: string;
	readonly experimentalEnvScrubbing: boolean;
	readonly credentials: Credentials;
	readonly execution: Readonly<Record<string, string>>;
	/** After a rejection, no session of the invocation can succeed. */
	readonly onRateLimit: (limit: RateLimit) => void;
	/** The spellings of a path on this machine, which a stored history leaves out and restores. */
	readonly spell: Spell;
	readonly machine: Machine;
}

/**
 * `CLAUDE_CODE_PROJECT_DIR_NAME` of every session. Each session has a config directory of its own
 * so that one name never collides and the file of a resumed session sits at a known path.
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
	 * messages. The message stream shows neither a slash command that the harness expands, a shell
	 * command of a skill, nor a call of the agent of a hook. Each one is written as
	 * `{ "type": "hook", "input": ... }`.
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
		signal,
		raw,
		onTotals,
	} = input;
	const agent = input.kind === 'agent';
	let plugins: readonly LoadedPlugin[] = [];
	let permissionMode: PermissionMode = 'dontAsk';
	if (input.kind === 'agent') {
		({ plugins } = input);
		permissionMode = 'auto';
	}

	await using bridge = await bridgeDirectory(
		input.sandbox.directory,
		input.sandbox.machine.platform,
	);
	const env = sessionEnvironment(input.sandbox, input, bridge?.path);
	const directories = [dirname(raw), env.CLAUDE_CONFIG_DIR];
	await Promise.all(directories.map(async path => await mkdir(path, { recursive: true })));

	// A rerun of the entry replaces its log. Append mode, so that a hook and the message loop never
	// overwrite each other's lines.
	await writeFile(raw, '');
	await using handle = await open(raw, 'a');
	const secret = secretOf(credentials);

	const uuid = randomUUID();
	const record = new SessionRecord(uuid);
	const watch = [{ hooks: [recordHook.bind(null, log, record)] }];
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
			includeHookEvents: true,
			hooks: {
				...Object.fromEntries(WATCHED.values().map(event => [event, watch])),
				...contextHooks(input),
			},
			env,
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
		// With scrubbing enabled Claude Code starts in `default` regardless of the requested mode.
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
						checkLoaded(message, plugins);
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

	return record.session;
}

/**
 * Linux `socat` accepts 108 bytes. Claude Code appends a 34-byte socket name.
 * Leave ten bytes for variation. `mkdtemp` adds six ASCII characters.
 */
export async function bridgeDirectory(directory: string, platform: NodeJS.Platform) {
	if (platform !== 'linux') return;

	const prefix = join(directory, '+bridge-');
	if (Buffer.byteLength(prefix) + 6 <= 64) return await mkdtempDisposable(prefix);
	throw new AscendoError(
		'The temporary path is too long for Claude Code sandbox sockets. Set `TMPDIR` to a shorter directory outside the project such as `/tmp`.',
	);
}

/** Agent Sessions and Votes share executable discovery. Each keeps its own profile and scratch space. */
export function sessionEnvironment(
	{
		credentials,
		execution,
		experimentalEnvScrubbing,
	}: Pick<Sandbox, 'credentials' | 'execution' | 'experimentalEnvScrubbing'>,
	{ home, temp }: Pick<CommonOptions, 'home' | 'temp'>,
	bridge?: string,
) {
	const config = configOf(home);
	return {
		...execution,
		...credentialEnvironment(credentials),
		...HARNESS_SWITCHES,
		CLAUDE_CODE_SUBPROCESS_ENV_SCRUB: experimentalEnvScrubbing ? '1' : '0',
		CLAUDE_CONFIG_DIR: config,
		CLAUDE_CODE_PROJECT_DIR_NAME: PROJECT,
		HOME: home,
		USERPROFILE: home,
		TMPDIR: bridge ?? temp,
		TMP: temp,
		TEMP: temp,
		CLAUDE_CODE_TMPDIR: temp,
	};
}

/** `CLAUDE_CONFIG_DIR` of a session: `.claude/` in its home, which matches the machine of a user. */
export function configOf(home: string) {
	return join(home, '.claude');
}

/** The resumed history stays the same. New facts thus come with the prompt. */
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

/** The callback answers nothing, so that the hooks of the plugin decide as they would without it. */
async function recordHook(
	log: (entry: HookEntry) => Promise<void>,
	record: SessionRecord,
	input: HookInput,
) {
	if (record.watch(input)) await log({ type: 'hook', input });
	return {};
}

interface HookEntry {
	readonly type: 'hook';
	readonly input: HookInput;
}
