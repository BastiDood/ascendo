import { packageVersion } from '@ascendo/adapter/version';
import type { Harness } from '@ascendo/core/harness';

import { runAgent } from './agent/index.ts';
import { InstallManifests, type Install } from './agent/plugins/index.ts';
import { credentialsFrom } from './credentials.ts';
import { runJudge } from './judge.ts';
import { normalize } from './normalize/index.ts';
import { scope } from './plugin/scope.ts';
import { hostVariables, userSkills } from './session/index.ts';
import { Overrides, Settings, VoteOverrides, type CodexSettings } from './settings.ts';
import { spell } from './spellings.ts';

declare module '@ascendo/core' {
	interface Runtimes {
		/** Codex, whose built-in tools graders name under `codex`. */
		readonly codex: true;
	}
}

export interface CodexOptions extends CodexSettings {
	/** Names the directories, the reports, the pin, and the front matter section of this harness. Defaults to `codex`; two harnesses of one suite need two IDs. */
	readonly id?: string;
	/** The harness whose sessions vote for the judges; without one, this harness judges its own runs. */
	readonly judge?: Harness;
}

/**
 * Codex through the Codex SDK with the fake servers in this process. A case or turn overrides
 * the defaults under the harness ID. Votes have fixed tools. Codex reports tokens but no price.
 */
export function codex({ id = 'codex', judge, ...given }: CodexOptions) {
	const settings = Settings.parse(given);
	const voting: Pick<CodexSettings, 'model' | 'effort'> = { model: settings.model };
	if (typeof settings.effort !== 'undefined') voting.effort = settings.effort;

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
		voting: { settings: voting, overrides: VoteOverrides },
		scope,
		start({ env }) {
			const key = credentialsFrom(env);
			const sandbox = {
				key,
				host: hostVariables(env),
				userSkills: userSkills(env),
				manifests: new InstallManifests(),
				installs: new Map<string, Promise<Install>>(),
				configs: new Map<string, Promise<void>>(),
				settings,
			};
			const judgeSandbox = { ...sandbox, settings: voting };
			return {
				normalize,
				agent: runAgent.bind(null, sandbox),
				judge: runJudge.bind(null, judgeSandbox),
				credential: key,
				spell,
			};
		},
	} satisfies Harness;

	return typeof judge === 'undefined' ? harness : { ...harness, judge };
}

export { MissingCredentialsError } from './credentials.ts';
export { PluginLoadError } from './agent/plugins/entry.ts';
export { MissingRolloutError } from './agent/recording.ts';
export type { CodexSettings } from './settings.ts';
