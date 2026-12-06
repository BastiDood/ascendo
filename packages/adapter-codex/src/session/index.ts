import { mkdir, open, readdir } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

import { ifExists, redact, type Totals } from '@ascendo/core/adapter';
import {
	Codex,
	type CodexOptions,
	type SandboxMode,
	type Thread,
	type ThreadOptions,
	type TurnOptions,
} from '@openai/codex-sdk';
import type { JsonObject } from 'type-fest';

import { Overrides, type CodexSettings } from '#settings.ts';

import { TurnRecord } from './turn.ts';

type Config = NonNullable<CodexOptions['config']>;

/** What every session of the invocation shares. */
export interface Sandbox {
	readonly key: string;
	/** The variables of the host that every session gets, read once from the host. */
	readonly host: Readonly<Record<string, string>>;
	/** The `SKILL.md` files of the user that every session disables, listed once from the host. */
	readonly userSkills: UserSkills;
	/** What every session of the harness starts from, which the overrides of a session change. */
	readonly settings: CodexSettings;
}

/**
 * The variables of the host that a session gets besides its credential and its homes. MXC, the
 * native sandbox of Windows, requires the host values of `SystemDrive` and `LOCALAPPDATA`. `PATH`
 * lets the shell commands of the agent find programs.
 */
const HOST_VARIABLES = ['PATH', 'SystemDrive', 'LOCALAPPDATA'];

export function hostVariables(env: Readonly<Record<string, string | undefined>>) {
	return Object.fromEntries(
		HOST_VARIABLES.flatMap(name => {
			const value = env[name];
			return typeof value === 'undefined' || value === '' ? [] : [[name, value]];
		}),
	);
}

/** The settings of one session: the settings of the harness, then the overrides that `Overrides` checked. */
export function sessionSettings({ settings }: Sandbox, overrides: JsonObject) {
	return { ...settings, ...Overrides.parse(overrides) };
}

/**
 * The `SKILL.md` of each skill of the user on Windows. There, Codex finds `~/.agents/skills` through
 * the profile folder of the account, which `HOME` and `USERPROFILE` do not change, and no setting
 * removes that root. Each session therefore disables each skill below it. Elsewhere, Codex finds the
 * root through `HOME`, which is the home of the session.
 */
export class UserSkills {
	readonly #profile: string | undefined;
	#listed: Promise<readonly string[]> | undefined;

	constructor({ USERPROFILE: profile }: Readonly<Record<string, string | undefined>>) {
		this.#profile = profile;
	}

	/** Lists the skills on the first call, so that an invocation without a session lists none. */
	async list() {
		this.#listed ??= skillFilesBelow(this.#profile);
		return await this.#listed;
	}
}

async function skillFilesBelow(profile: string | undefined) {
	if (process.platform !== 'win32' || typeof profile === 'undefined' || profile === '') return [];

	const root = join(profile, '.agents', 'skills');
	const entries = (await ifExists(async () => await readdir(root, { recursive: true }))) ?? [];
	return entries.filter(entry => basename(entry) === 'SKILL.md').map(entry => join(root, entry));
}

/** The home of a session and its `CODEX_HOME`, which `codexHomeOf` places outside the home. */
export interface CodexPlace {
	readonly home: string;
	readonly codexHome: string;
}

/**
 * A Codex process for one session, because the config of a Codex instance applies to all its
 * threads. Codex refuses a `CODEX_HOME` that does not exist.
 */
export async function codexFor(
	{ key, host, userSkills }: Sandbox,
	{ home, codexHome }: CodexPlace,
	config: Config,
) {
	const [hidden] = await Promise.all([userSkills.list(), mkdir(codexHome, { recursive: true })]);

	return new Codex({
		env: {
			...host,
			CODEX_API_KEY: key,
			CODEX_HOME: codexHome,
			HOME: home,
			USERPROFILE: home,
		},
		config: { ...isolation(hidden), ...config },
	});
}

/**
 * The config of every session. MXC is the native sandbox of Windows. It needs no setup and changes
 * no account, ACL, or firewall rule of the host. Without project root markers, the working directory
 * is the root of the project, so no config or skill of a parent directory reaches the session. The
 * shell commands of the agent get no variable whose name looks like a secret, such as the credential
 * of the session. The other settings keep the project instructions, the memories, the bundled skills
 * of Codex, and the `hidden` skills of the user out of the session.
 */
function isolation(hidden: readonly string[]) {
	const config: Config = {
		project_root_markers: [],
		project_doc_max_bytes: 0,
		shell_environment_policy: { ignore_default_excludes: false },
		memories: { use_memories: false, generate_memories: false },
		skills: {
			bundled: { enabled: false },
			config: hidden.map(path => ({ path, enabled: false })),
		},
	};
	if (process.platform === 'win32') config.windows = { sandbox: 'mxc' };
	return config;
}

/**
 * `CODEX_HOME` of a session: `+codex/<name of the home>/.codex/` beside its home. A command of the
 * agent that searches its home then does not reach the plugins below `CODEX_HOME`, and the directory
 * keeps the name that it has on the machine of a user. Each home has a name of its own in its
 * directory, so no two homes share a `CODEX_HOME`.
 */
export function codexHomeOf(home: string) {
	return join(dirname(home), '+codex', basename(home), '.codex');
}

/** No approvals, no network, and no web search, so that a session depends only on its case. */
export function threadOptions(
	{ model, effort }: CodexSettings,
	cwd: string,
	sandboxMode: SandboxMode,
) {
	const options: ThreadOptions = {
		model,
		workingDirectory: cwd,
		skipGitRepoCheck: true,
		sandboxMode,
		approvalPolicy: 'never',
		networkAccessEnabled: false,
		webSearchMode: 'disabled',
	};
	if (typeof effort !== 'undefined') options.modelReasoningEffort = effort;
	return options;
}

export interface TurnRun {
	readonly sandbox: Sandbox;
	readonly thread: Thread;
	readonly prompt: string;
	readonly model: string;
	/** The JSON schema of the final message, which only a judge gives. */
	readonly outputSchema?: TurnOptions['outputSchema'];
	readonly raw: string;
	readonly signal: AbortSignal;
	readonly onTotals: (totals: Totals) => void;
}

/**
 * Each event is written as it arrives, so that a session that crashes still leaves its events. Codex
 * reports a failed request only as a message, so a rate limit fails the session like any other error.
 */
export async function runTurn({
	sandbox: { key },
	thread,
	prompt,
	model,
	outputSchema,
	raw,
	signal,
	onTotals,
}: TurnRun) {
	signal.throwIfAborted();
	// A rerun of the entry replaces its log.
	await mkdir(dirname(raw), { recursive: true });
	await using handle = await open(raw, 'w');

	const started = performance.now();
	const record = new TurnRecord(model, onTotals);
	try {
		const { events } = await thread.runStreamed(prompt, { signal, outputSchema });
		for await (const event of events) {
			await handle.write(`${redact(JSON.stringify(event), key)}\n`);
			record.observe(event);
		}
	} catch (error) {
		// An abort ends the stream, and its reason is thrown below instead. Codex exits with an error
		// after a turn that failed, and the events of the turn already name the failure.
		if (!signal.aborted && !record.failed) throw error;
	}

	if (!record.completed) signal.throwIfAborted();
	return record.result(thread.id, Math.round(performance.now() - started));
}
