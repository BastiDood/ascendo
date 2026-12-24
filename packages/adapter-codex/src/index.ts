import { packageVersion } from '@ascendo/adapter/version';
import { AscendoError } from '@ascendo/core';
import type { Harness, HarnessConfig } from '@ascendo/core/harness';
import { z } from 'zod';

import { runAgent } from './agent/index.ts';
import type { Install } from './agent/plugins/index.ts';
import { credentialsFrom } from './credentials.ts';
import { prepareJudge } from './judge.ts';
import { normalize } from './normalize/index.ts';
import { scope } from './plugin/scope.ts';
import { hostVariables, userSkills } from './session/index.ts';
import {
	Overrides,
	VoteOverrides,
	type CodexOverrides,
	type CodexSettings,
	type CodexVoteSettings,
} from './settings.ts';
import { spell } from './spellings.ts';

declare module '@ascendo/core' {
	interface Runtimes {
		/** Codex, whose built-in tools graders name under `codex`. */
		readonly codex: true;
	}
}

export interface CodexOptions extends CodexOverrides {
	/** Names the directories, the reports, the pin, and the front matter section of this harness. Defaults to `codex`; two harnesses of one suite need two IDs. */
	readonly id?: string;
	/** The harness whose sessions vote for the judges; without one, this harness judges its own runs. */
	readonly judge?: HarnessConfig;
}

const VOTE_DEFAULTS = Object.freeze({
	model: 'gpt-6-luna',
	effort: 'low',
} satisfies CodexVoteSettings);

/**
 * Codex through the Codex SDK with the fake servers in this process. A case or turn overrides
 * the defaults under the harness ID. Votes have fixed built-in tools. Codex reports tokens but no price.
 */
export function codex({ id = 'codex', judge, ...given }: CodexOptions = {}) {
	let configured: CodexOverrides;
	try {
		configured = Overrides.parse(given);
	} catch (error) {
		throw error instanceof z.ZodError
			? new AscendoError(`Invalid settings for Harness \`${id}\`.`, { cause: error })
			: error;
	}

	const settings = {
		model: 'gpt-6.1-terra',
		effort: 'medium',
		...configured,
	} satisfies CodexSettings;
	const { model = VOTE_DEFAULTS.model, effort = VOTE_DEFAULTS.effort } = configured;
	const voting = { model, effort };

	const harness = {
		id,
		runtime: 'codex',
		scheduling: { runs: 'parallel', votes: 'parallel' },
		/** The version of the Codex SDK. It pins the version of Codex with its system prompt and tools. */
		// The entry is `dist/index.js` of the package.
		version: async () =>
			await packageVersion(
				new URL('../package.json', import.meta.resolve('@openai/codex-sdk')),
			),
		settings,
		overrides: Overrides,
		voting: { settings: voting, defaults: VOTE_DEFAULTS, overrides: VoteOverrides },
		scope,
		start({ env }) {
			const key = credentialsFrom(env);
			const sandbox = {
				key,
				host: hostVariables(env),
				userSkills: userSkills(env),
				installs: new Map<string, Promise<Install>>(),
			};
			return {
				normalize,
				agent: runAgent.bind(null, sandbox),
				prepareJudge: prepareJudge.bind(null, sandbox),
				credential: key,
				spell,
			};
		},
	} satisfies Harness<CodexSettings, CodexVoteSettings>;

	return typeof judge === 'undefined' ? harness : { ...harness, judge };
}

export { MissingCredentialsError } from './credentials.ts';
export { PluginLoadError } from './plugin/manifests.ts';
export { MissingRolloutError } from './agent/recording.ts';
export type { CodexSettings } from './settings.ts';
