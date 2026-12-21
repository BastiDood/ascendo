import { homedir, tmpdir } from 'node:os';

import { packageVersion } from '@ascendo/adapter/version';
import type { NativeSources } from '@ascendo/core';
import type { Harness } from '@ascendo/core/harness';
import type { Writable } from 'type-fest';

import { runAgent } from './agent/index.ts';
import { credentialsFrom, secretOf } from './credentials.ts';
import { decode, type ClaudeEntry } from './entries.ts';
import { runJudge } from './judge.ts';
import { normalize } from './normalize.ts';
import { scope } from './plugin/scope.ts';
import { Overrides, Settings, VoteOverrides, type ClaudeSettings } from './settings.ts';
import { spellIn } from './spellings.ts';

declare module '@ascendo/core' {
	interface Runtimes {
		/** Claude Code, whose built-in tools graders name under `claude`. */
		readonly claude: ClaudeEntry;
	}
}

interface ClaudeNative extends Writable<NativeSources<ClaudeEntry>> {
	runtime: 'claude';
}

export interface ClaudeOptions extends ClaudeSettings {
	/** Names the directories, the reports, the pin, and the front matter section of this harness. Defaults to `claude`; two harnesses of one suite need two IDs. */
	readonly id?: string;
	/** The harness whose sessions vote for the judges; without one, this harness judges its own runs. */
	readonly judge?: Harness;
}

/**
 * Claude Code through the Claude Agent SDK with the fake servers in this process.
 * A case or turn overrides the defaults under the harness ID. Votes have fixed tools.
 */
export function claude({ id = 'claude', judge, ...given }: ClaudeOptions) {
	const settings = Settings.parse(given);
	const { tools: _, allowedDomains: _domains, ...voting } = settings;
	const harness = {
		id,
		runtime: 'claude',
		scheduling: { runs: 'sequential', votes: 'first-then-parallel' },
		/** The version of the Agent SDK. It pins the version of Claude Code with its system prompt and tools. */
		version: async () =>
			await packageVersion(
				new URL('package.json', import.meta.resolve('@anthropic-ai/claude-agent-sdk')),
			),
		settings,
		overrides: Overrides,
		voting: { settings: voting, overrides: VoteOverrides },
		scope,
		start({ env, onRateLimit }) {
			// The temp folder is read once, when the invocation starts.
			const temp = tmpdir();
			const spell = spellIn.bind(null, temp);
			const credentials = credentialsFrom(env);
			const machine = { platform: process.platform, temp, hostHome: homedir() };
			const sandbox = { credentials, onRateLimit, settings, spell, machine };
			const judgeSandbox = { ...sandbox, settings: voting };
			return {
				async evidence(open, tools) {
					const native: ClaudeNative = { ...open(decode), runtime: 'claude' };
					const activity = await normalize(native, tools);
					return { native, activity };
				},
				agent: async run => await runAgent(sandbox, run),
				judge: async run => await runJudge(judgeSandbox, run),
				credential: secretOf(credentials),
				spell,
			};
		},
	} satisfies Harness;

	return typeof judge === 'undefined' ? harness : { ...harness, judge };
}

export { MissingCredentialsError } from './credentials.ts';
export { PluginDirectoryError, PluginFileError } from './plugin/scope.ts';
export { PluginLoadError } from './session/plugins.ts';
export type { ClaudeSettings } from './settings.ts';
