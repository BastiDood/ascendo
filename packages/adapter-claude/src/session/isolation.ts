import type { Settings } from '@anthropic-ai/claude-agent-sdk';
import { AscendoError } from '@ascendo/core';
import type { LoadedPlugin } from '@ascendo/core/harness';

import { driveOf } from '#spellings.ts';

/** The machine that runs every session of the invocation, read once when the invocation starts. */
export interface Machine {
	readonly platform: NodeJS.Platform;
	/** The temp folder of the machine. It holds the directory of every invocation. */
	readonly temp: string;
	readonly hostHome: string;
}

interface SessionAccess {
	readonly temp: string;
	readonly options: { readonly cwd: string };
}

interface AgentAccess extends SessionAccess {
	readonly kind: 'agent';
	readonly home: string;
	readonly state: string;
	readonly plugins: readonly Pick<LoadedPlugin, 'root'>[];
	readonly allowedDomains?: string[] | null | undefined;
}

interface JudgeAccess extends SessionAccess {
	readonly kind: 'judge';
}

type SandboxFiles = NonNullable<NonNullable<Settings['sandbox']>['filesystem']>;

export type SessionIsolation = ReturnType<typeof isolationOf>;

/**
 * Agent file tools can read the private temporary directory and loaded Plugin roots.
 * A Vote can also write its own scripts. `//` anchors each rule at the file system root.
 * Claude Code matches the drive form on Windows. It can still classify the shell command itself.
 *
 * `blockReadsExemptPaths` is missing from the settings reference of Claude Code. The `Settings` type
 * of `@anthropic-ai/claude-agent-sdk` and the Claude Code that it bundles define it.
 * Claude Code reads it only from the settings of the query. A working directory would enter the
 * system prompt and open the plugin copy to writes. This setting does neither.
 */
export function isolationOf(
	{ platform, temp, hostHome }: Machine,
	session: AgentAccess | JudgeAccess,
) {
	const { cwd } = session.options;
	let domains: string[] | null | undefined = [];
	const permissions: NonNullable<Settings['permissions']> = {
		blockReadsOutsideWorkingDirectories: true,
		blockWritesOutsideWorkingDirectories: true,
	};
	let filesystem: SandboxFiles;
	if (session.kind === 'judge') {
		// Claude Code checks both `Write` and `Edit` against `Edit` rules.
		permissions.workingDirectoriesAsGiven = [cwd, session.temp];
		permissions.additionalDirectories = [session.temp];
		permissions.allow = [`Edit(/${driveOf(session.temp)}/**)`];
		permissions.deny = [`Edit(/${driveOf(cwd)}/**)`];
		filesystem = {
			denyRead: [temp, hostHome],
			allowRead: [cwd, session.temp],
			denyWrite: [cwd],
			allowWrite: [session.temp],
		};
	} else {
		domains = session.allowedDomains;
		const plugins = session.plugins.map(({ root }) => root);
		const roots = [session.temp, ...plugins];
		permissions.workingDirectoriesAsGiven = [cwd];
		permissions.blockReadsExemptPaths = roots;
		permissions.allow = roots.map(root => `Read(/${driveOf(root)}/**)`);
		filesystem = {
			denyRead: [temp, hostHome],
			denyWrite: plugins,
			allowRead: [session.home, session.state, ...plugins],
		};
	}

	if (platform === 'win32') {
		if (session.kind === 'judge' || !Array.isArray(domains)) {
			return { permissions } satisfies Settings;
		}
		throw new AscendoError(
			'Claude Code cannot enforce offline or restricted shell access on native Windows. Run the Suite in WSL2 or set `allowedDomains: null` for unsandboxed shell access.',
		);
	}

	const sandbox = {
		enabled: true,
		failIfUnavailable: true,
		allowUnsandboxedCommands: false,
		// In `auto` mode, the classifier reviews hosts named by a command when the list is not strict.
		network: {
			allowedDomains: domains ?? [],
			strictAllowlist: domains !== null,
		},
		filesystem,
	};
	return { permissions, sandbox } satisfies Settings;
}
