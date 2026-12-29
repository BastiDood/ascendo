import { homedir, tmpdir } from 'node:os';

import { packageVersion } from '@ascendo/adapter/version';
import { HarnessSettingsError, type Harness, type HarnessConfig } from '@ascendo/core/harness';
import { z } from 'zod';

import { runAgent } from './agent/index.ts';
import { credentialsFrom, secretOf } from './credentials.ts';
import { executionEnvironment } from './environment.ts';
import { prepareJudge } from './judge.ts';
import { normalize } from './normalize.ts';
import { scope } from './plugin/scope.ts';
import {
	Configuration,
	Overrides,
	VoteOverrides,
	type ClaudeSettings,
	type ClaudeVoteSettings,
	type ConfigurationInput,
} from './settings.ts';
import { spellIn } from './spellings.ts';

declare module '@ascendo/core' {
	interface Runtimes {
		/** Claude Code, whose built-in tools graders name under `claude`. */
		readonly claude: true;
	}
}

export interface ClaudeOptions extends ConfigurationInput {
	/** Names the directories, the reports, the pin, and the front matter section of this harness. Defaults to `claude`; two harnesses of one suite need two IDs. */
	readonly id?: string;
	/** The harness whose sessions vote for the judges; without one, this harness judges its own runs. */
	readonly judge?: HarnessConfig;
}

const VOTE_DEFAULTS = Object.freeze({
	model: 'claude-haiku-5-5',
	effort: 'low',
} satisfies ClaudeVoteSettings);

/**
 * Claude Code through the Claude Agent SDK with the fake servers in this process.
 * A Case overrides the defaults under the Harness ID. Votes have fixed built-in tools.
 */
export function claude({ id = 'claude', judge, ...given }: ClaudeOptions = {}) {
	let options: Configuration;
	try {
		options = Configuration.parse(given);
	} catch (error) {
		throw error instanceof z.ZodError ? new HarnessSettingsError(id, { cause: error }) : error;
	}

	const { experimentalEnvScrubbing, maxJudgeVoteRetries, ...configured } = options;
	const settings = {
		model: 'claude-sonnet-5-6',
		effort: 'medium',
		...configured,
	} satisfies ClaudeSettings;
	const { tools: _, allowedDomains: _domains, ...vote } = configured;
	const voting = { ...VOTE_DEFAULTS, ...vote };
	const harness = {
		id,
		runtime: 'claude',
		scheduling: { runs: 'first-then-parallel', votes: 'first-then-parallel' },
		/** The version of the Agent SDK. It pins the version of Claude Code with its system prompt and tools. */
		version: async () =>
			await packageVersion(
				new URL('package.json', import.meta.resolve('@anthropic-ai/claude-agent-sdk')),
			),
		settings,
		overrides: Overrides,
		voting: {
			maxRetries: maxJudgeVoteRetries,
			settings: voting,
			defaults: VOTE_DEFAULTS,
			overrides: VoteOverrides,
		},
		scope,
		start({ directory, env, onRateLimit }) {
			// The temp folder is read once, when the invocation starts.
			const temp = tmpdir();
			const spell = spellIn.bind(null, temp);
			const credentials = credentialsFrom(env);
			const machine = { platform: process.platform, temp, hostHome: homedir() };
			const execution = executionEnvironment(env, machine.platform);
			const sandbox = {
				directory,
				credentials,
				execution,
				experimentalEnvScrubbing,
				onRateLimit,
				spell,
				machine,
			};
			return {
				normalize,
				agent: runAgent.bind(null, sandbox),
				prepareJudge: prepareJudge.bind(null, sandbox),
				credential: secretOf(credentials),
				spell,
			};
		},
	} satisfies Harness<ClaudeSettings, ClaudeVoteSettings>;

	return typeof judge === 'undefined' ? harness : { ...harness, judge };
}

export { MissingCredentialsError } from './credentials.ts';
export { PluginDirectoryError, PluginFileError } from './plugin/scope.ts';
export { PluginLoadError } from './session/plugins.ts';
export type { ClaudeSettings };
