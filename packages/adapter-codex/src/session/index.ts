import { mkdir, open, readdir } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

import { ifExists } from '@ascendo/adapter/files';
import { redact } from '@ascendo/adapter/redact';
import { once } from '@ascendo/adapter/settle';
import type { AgentRun, Totals } from '@ascendo/core/harness';
import {
	Codex,
	type CodexOptions,
	type SandboxMode,
	type Thread,
	type ThreadOptions,
	type TurnOptions,
} from '@openai/codex-sdk';
import type { JsonObject } from 'type-fest';

import type { Install, InstallManifests } from '#agent/plugins/index.ts';
import { CACHE } from '#plugin/layout.ts';
import { Overrides, type CodexSettings } from '#settings.ts';

import { TurnRecord } from './turn.ts';

type Config = NonNullable<CodexOptions['config']>;
type ToolFeatures = Pick<CodexSettings, 'shellTool' | 'viewImage' | 'updatePlan'>;

interface AgentSettings extends ToolFeatures, Pick<CodexSettings, 'allowedDomains'> {}

interface Features extends Record<string, boolean> {
	omit_skill_descriptions: false;
	shell_tool?: boolean;
	view_image?: boolean;
}

/** What every session of the invocation shares. */
export interface Sandbox {
	readonly key: string;
	/** The variables of the host that every session gets, read once from the host. */
	readonly host: Readonly<Record<string, string>>;
	/** The `SKILL.md` files of the user that every session disables, listed once from the host. */
	readonly userSkills: () => Promise<readonly string[]>;
	/** What every session of the harness starts from, which the overrides of a session change. */
	readonly settings: CodexSettings;
	/** The manifests that each install writes, read once per plugin. */
	readonly manifests: InstallManifests;
	/**
	 * The installs in the recorded Codex homes by their path. A history names the plugins there. The
	 * sessions that continue it share each install.
	 */
	readonly installs: Map<string, Promise<Install>>;
}

/**
 * The variables of the host that a session gets besides its credential and its homes. MXC, the
 * native sandbox of Windows, requires the host values of `SystemDrive` and `LOCALAPPDATA`. `PATH`
 * lets the shell commands of the agent find programs.
 */
const HOST_VARIABLES = ['PATH', 'SystemDrive', 'LOCALAPPDATA'];

/** A variable of the host that a session gets. */
type HostVariable = [name: string, value: string];

export function hostVariables(env: Readonly<Record<string, string | undefined>>) {
	return Object.fromEntries(
		HOST_VARIABLES.reduce<HostVariable[]>((variables, name) => {
			const value = env[name];
			if (typeof value === 'string' && value !== '') variables.push([name, value]);
			return variables;
		}, []),
	);
}

/** The settings of one session: the settings of the harness, then the overrides that `Overrides` checked. */
export function sessionSettings({ settings }: Pick<Sandbox, 'settings'>, overrides: JsonObject) {
	return { ...settings, ...Overrides.parse(overrides) };
}

/**
 * The `SKILL.md` of each skill of the user on Windows. There, Codex finds `~/.agents/skills` through
 * the profile folder of the account, which `HOME` and `USERPROFILE` do not change. No setting
 * removes that root. Each session therefore disables each skill below it. Elsewhere, Codex finds the
 * root through `HOME`, which is the home of the session.
 */
export function userSkills({ USERPROFILE: profile }: Readonly<Record<string, string | undefined>>) {
	return once(async () => {
		if (process.platform !== 'win32' || typeof profile === 'undefined' || profile === '') {
			return [];
		}

		const root = join(profile, '.agents', 'skills');
		const entries = await ifExists(async () => await readdir(root, { recursive: true }));
		return typeof entries === 'undefined'
			? []
			: entries
					.filter(entry => basename(entry) === 'SKILL.md')
					.map(entry => join(root, entry));
	});
}

/**
 * A Codex process for one session. The config of a Codex instance applies to all its
 * threads. `CODEX_HOME` is the state directory of the session, which the Runner creates.
 */
export async function codexFor(
	{ key, host, userSkills }: Sandbox,
	{ home, state, temp, roots = [] }: CodexHome,
	config: Config,
	tools?: AgentSettings,
) {
	const hidden = await userSkills();

	return new Codex({
		env: {
			...host,
			TMPDIR: temp,
			TMP: temp,
			TEMP: temp,
			CODEX_API_KEY: key,
			CODEX_HOME: state,
			HOME: home,
			USERPROFILE: home,
		},
		config: { ...config, ...isolation(hidden, tools ?? { shellTool: true }) },
		configOverrides: permissionProfile(roots, temp, tools),
	});
}

interface CodexHome extends Pick<AgentRun, 'home' | 'state' | 'temp'> {
	/** Each Codex home whose installed plugins the agent can read. */
	readonly roots?: readonly string[];
}

/**
 * The SDK splits `config` keys at dots. Inline TOML in `configOverrides` keeps each hostname
 * and Plugin cache path intact. Passing `--sandbox` would replace the named permission profile.
 * Only agent Sessions and Recordings can read the installed Plugins.
 */
export function permissionProfile(
	roots: readonly string[],
	temp: string,
	agent?: Pick<CodexSettings, 'allowedDomains'>,
) {
	const filesystem = ['":minimal"="read"'];
	if (typeof agent === 'undefined') {
		filesystem.push('":workspace_roots"="read"', `${JSON.stringify(temp)}="write"`);
	} else {
		filesystem.push(
			'":workspace_roots"="write"',
			`${JSON.stringify(temp)}="write"`,
			...roots.map(root => `${JSON.stringify(join(root, ...CACHE))}="read"`),
		);
	}

	const overrides = [
		'default_permissions="ascendo"',
		`permissions.ascendo.filesystem={${filesystem.join(',')}}`,
	];
	const hosts = new Set(agent?.allowedDomains === null ? ['*'] : agent?.allowedDomains);
	if (hosts.size > 0) {
		const domains = hosts
			.values()
			.map(host => `${JSON.stringify(host)}="allow"`)
			.toArray();
		overrides.push(
			'features.network_proxy=true',
			`permissions.ascendo.network={enabled=true,allow_upstream_proxy=false,domains={${domains.join(',')}}}`,
		);
	}
	return overrides;
}

/**
 * The config of every session. MXC is the native sandbox of Windows. It needs no setup and changes
 * no account, ACL, or firewall rule of the host. Without project root markers, the working directory
 * is the root of the project. No config or skill of a parent directory therefore reaches the session.
 * The shell commands of the agent get no variable whose name looks like a secret, such as the
 * credential of the session. The other settings keep the project instructions, the memories, the
 * bundled skills of Codex, and the `hidden` skills of the user out of the session. The skill list
 * keeps the description of each skill. Codex omits it by default. The model of Claude Code sees it.
 */
export function isolation(
	hidden: readonly string[],
	{ shellTool, viewImage, updatePlan }: ToolFeatures,
	// oxlint-disable-next-line slopstopper/no-inferrable-return-type -- Declaration emit cannot name the SDK's private CodexConfigObject (TS4058).
): Config {
	const features: Features = { omit_skill_descriptions: false };
	if (typeof shellTool !== 'undefined') features.shell_tool = shellTool;
	if (typeof viewImage !== 'undefined') features.view_image = viewImage;

	const config: Config = {
		features,
		project_root_markers: [],
		project_doc_max_bytes: 0,
		shell_environment_policy: { ignore_default_excludes: false },
		memories: { use_memories: false, generate_memories: false },
		skills: {
			bundled: { enabled: false },
			config: hidden.map(path => ({ path, enabled: false })),
		},
	};
	if (typeof updatePlan !== 'undefined') config.tools = { update_plan: { enabled: updatePlan } };
	if (process.platform === 'win32') config.windows = { sandbox: 'mxc' };
	return config;
}

/** Hosted search is independent of shell network access. Votes always run without search. */
export function threadOptions(
	{ model, effort, webSearchMode = 'disabled' }: CodexSettings,
	cwd: string,
	sandboxMode: Extract<SandboxMode, 'workspace-write' | 'read-only'>,
) {
	const options: ThreadOptions = {
		model,
		workingDirectory: cwd,
		skipGitRepoCheck: true,
		approvalPolicy: 'never',
		webSearchMode: sandboxMode === 'read-only' ? 'disabled' : webSearchMode,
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
 * Each event is written as it arrives, so that a session that crashes still leaves its events.
 * Codex reports a failed request only as a message. A rate limit therefore fails the session like
 * any other error.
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
		// An abort ends the stream. Its reason is thrown below instead. Codex exits with an error
		// after a turn that failed. The events of the turn already name the failure.
		if (!signal.aborted && !record.failed) throw error;
	}

	if (!record.completed) signal.throwIfAborted();
	return record.result(thread.id, Math.round(performance.now() - started));
}
