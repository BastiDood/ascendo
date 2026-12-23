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

interface AgentAccess {
	readonly kind: 'agent';
	readonly home: string;
	readonly state: string;
	readonly plugins: readonly Pick<LoadedPlugin, 'root'>[];
	readonly allowedDomains?: string[] | null | undefined;
	readonly options: { readonly cwd: string };
}

interface JudgeAccess {
	readonly kind: 'judge';
	readonly temp: string;
	readonly options: { readonly cwd: string };
}

type SandboxFiles = NonNullable<NonNullable<Settings['sandbox']>['filesystem']>;

export type SessionIsolation = ReturnType<typeof isolationOf>;

/**
 * Keeps a session out of the files of every other session and of the plugin copy. The file tools of
 * Claude Code refuse every path outside the working directory, apart from the files that Claude Code
 * itself needs. That exception misses a plugin that loads in place. The file tools therefore may also
 * read the roots of the plugins of the session. The exemption leaves out a shell command that hands
 * such a path to a program, such as `node <root>/scripts/render.mjs`. A `Read` allow rule for each
 * root lets it through. The `//` of the rule anchors it at the root of the file system. Claude Code
 * matches the rule against the drive form of a Windows path. Claude Code supports no sandbox for
 * shell commands on native Windows. On other platforms the Vote sandbox grants shell commands read
 * access to the evidence and write access to the private Vote directory. It allows no network hosts.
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
	let roots: readonly string[] = [];
	let filesystem: SandboxFiles;
	if (session.kind === 'judge') {
		filesystem = {
			denyRead: [temp, hostHome],
			allowRead: [cwd, session.temp],
			denyWrite: [cwd],
			allowWrite: [session.temp],
		};
	} else {
		domains = session.allowedDomains;
		roots = session.plugins.map(({ root }) => root);
		filesystem = {
			denyRead: [temp, hostHome],
			denyWrite: [...roots],
			allowRead: [session.home, session.state, ...roots],
		};
	}

	const permissions = {
		workingDirectoriesAsGiven: [cwd],
		blockReadsOutsideWorkingDirectories: true,
		blockWritesOutsideWorkingDirectories: true,
		blockReadsExemptPaths: [...roots],
		allow: roots.map(root => `Read(/${driveOf(root)}/**)`),
	};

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
