import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { Harness } from '@ascendo/core/adapter';
import { z } from 'zod';

import { PluginCopies, runAgent } from './agent/index.ts';
import { credentialsFrom } from './credentials.ts';
import { runJudge } from './judge.ts';
import { hostVariables, UserSkills } from './session/index.ts';
import { Overrides, Settings, type CodexSettings } from './settings.ts';
import { spell } from './spellings.ts';

// The installed Codex SDK has a version, or the installation is broken.
const Manifest = z.object({ version: z.string() });

export interface CodexOptions extends CodexSettings {
	/** Names the directories, the reports, the pin, and the front matter section of this harness. Defaults to `codex`; two harnesses of one suite need two IDs. */
	readonly id?: string;
	/** The harness whose sessions vote for the judges; without one, this harness judges its own runs. */
	readonly judge?: Harness;
}

/**
 * Codex through the Codex SDK, with the fake servers in this process. Every session starts from
 * `settings`, and the `codex:` section of a front matter overrides them. Codex reports tokens but no
 * price, so its sessions have no cost.
 */
export function codex({ id = 'codex', judge, ...given }: CodexOptions) {
	const settings = Settings.parse(given);
	const harness = {
		id,
		version,
		settings,
		overrides: Overrides,
		start({ env, onRateLimit, directory }) {
			const sandbox = {
				key: credentialsFrom(env),
				host: hostVariables(env),
				userSkills: new UserSkills(env),
				onRateLimit,
				settings,
			};
			const copies = new PluginCopies(join(directory, 'plugins'));
			return {
				agent: async run => await runAgent(sandbox, copies, run),
				judge: async run => await runJudge(sandbox, run),
				spell,
			};
		},
	} satisfies Harness;

	return typeof judge === 'undefined' ? harness : { ...harness, judge };
}

/** The version of the Codex SDK, which pins the version of Codex and so its system prompt and tools. */
async function version() {
	const entry = import.meta.resolve('@openai/codex-sdk');
	// The entry is `dist/index.js` of the package.
	const manifest: unknown = JSON.parse(await readFile(new URL('../package.json', entry), 'utf8'));
	const { version: installed } = Manifest.parse(manifest);
	return installed;
}

export { MissingCredentialsError } from './credentials.ts';
export { MissingRolloutError } from './agent/recording.ts';
export type { CodexSettings } from './settings.ts';
