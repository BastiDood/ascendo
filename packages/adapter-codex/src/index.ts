import { packageVersion } from '@ascendo/adapter/version';
import type { NativeSources } from '@ascendo/core';
import type { Harness } from '@ascendo/core/harness';
import type { Writable } from 'type-fest';

import { runAgent } from './agent/index.ts';
import { InstallManifests } from './agent/plugins/index.ts';
import { credentialsFrom } from './credentials.ts';
import { decode, type CodexEntry } from './entries.ts';
import { runJudge } from './judge.ts';
import { normalize } from './normalize.ts';
import { scope } from './plugin/scope.ts';
import { hostVariables, UserSkills, voteAccess } from './session/index.ts';
import { Overrides, Settings, VoteOverrides, type CodexSettings } from './settings.ts';
import { spell } from './spellings.ts';

declare module '@ascendo/core' {
	interface Runtimes {
		/** Codex, whose built-in tools graders name under `codex`. */
		readonly codex: CodexEntry;
	}
}

interface CodexNative extends Writable<NativeSources<CodexEntry>> {
	runtime: 'codex';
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
		voting: {
			settings: { ...voting, access: voteAccess(process.platform) },
			overrides: VoteOverrides,
		},
		scope,
		start({ env }) {
			const key = credentialsFrom(env);
			const sandbox = {
				key,
				host: hostVariables(env),
				userSkills: new UserSkills(env),
				manifests: new InstallManifests(),
				settings,
			};
			const judgeSandbox = { ...sandbox, settings: voting };
			return {
				async evidence(open) {
					const native: CodexNative = { ...open(decode), runtime: 'codex' };
					const activity = await normalize(native);
					return { native, activity };
				},
				agent: async run => await runAgent(sandbox, run),
				judge: async run => await runJudge(judgeSandbox, run),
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
