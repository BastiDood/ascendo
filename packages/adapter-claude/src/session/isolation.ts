import { posix } from 'node:path';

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

/** The directories that one session may read. */
export interface SessionDirectories {
	readonly home: string;
	readonly cwd: string;
	readonly state: string;
	/** The plugins that the session loads; none in the baseline condition. */
	readonly plugins: readonly Pick<LoadedPlugin, 'root'>[];
}

/**
 * Keeps a session out of the files of every other session and of the plugin copy. The file tools of
 * Claude Code refuse every path outside the working directory, apart from the files that Claude Code
 * itself needs. That exception misses a plugin that loads in place. The file tools therefore may also
 * read the roots of the plugins of the session. The exemption leaves out a shell command that hands
 * such a path to a program, such as `node <root>/scripts/render.mjs`. A `Read` allow rule for each
 * root lets it through. The `//` of the rule anchors it at the root of the file system. Claude Code
 * matches the rule against the drive form of a Windows path. Claude Code supports no sandbox for
 * shell commands on native Windows. Everywhere else the sandbox hides the temp folder from them and
 * opens only the directories of the session. Its temp directory then moves into the home, where no
 * other session writes. A shell command can reach only the listed hosts.
 *
 * `blockReadsExemptPaths` is missing from the settings reference of Claude Code. The `Settings` type
 * of `@anthropic-ai/claude-agent-sdk` and the Claude Code that it bundles define it.
 * Claude Code reads it only from the settings of the query. A working directory would enter the
 * system prompt and open the plugin copy to writes. This setting does neither.
 */
export function isolationOf(
	{ platform, temp, hostHome }: Machine,
	{ home, cwd, state, plugins }: SessionDirectories,
	allowedDomains?: string[] | null,
) {
	const roots = plugins.map(({ root }) => root);
	const permissions = {
		workingDirectoriesAsGiven: [cwd],
		blockReadsOutsideWorkingDirectories: true,
		blockWritesOutsideWorkingDirectories: true,
		blockReadsExemptPaths: roots,
		allow: roots.map(root => `Read(/${driveOf(root)}/**)`),
	};

	if (platform === 'win32') {
		if (!Array.isArray(allowedDomains)) {
			return { settings: { permissions } satisfies Settings, env: {} };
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
		network: { allowedDomains: allowedDomains ?? [], strictAllowlist: allowedDomains !== null },
		filesystem: {
			denyRead: [temp, hostHome],
			denyWrite: roots,
			allowRead: [home, state, ...roots],
		},
	};
	return {
		settings: { permissions, sandbox } satisfies Settings,
		// Only a POSIX system gets here.
		env: { TMPDIR: posix.join(home, '.tmp') },
	};
}
