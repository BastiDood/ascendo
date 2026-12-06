import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';

import type { Harness } from '@ascendo/core/adapter';
import { z } from 'zod';

import { runAgent } from './agent/index.ts';
import { credentialsFrom, secretOf } from './credentials.ts';
import { runJudge } from './judge.ts';
import { scope } from './plugin/scope.ts';
import { Overrides, Settings, type ClaudeSettings } from './settings.ts';
import { spellIn } from './spellings.ts';

// The installed Agent SDK has a version, or the installation is broken.
const Manifest = z.object({ version: z.string() });

export interface ClaudeOptions extends ClaudeSettings {
	/** Names the directories, the reports, the pin, and the front matter section of this harness. Defaults to `claude`; two harnesses of one suite need two IDs. */
	readonly id?: string;
	/** The harness whose sessions vote for the judges; without one, this harness judges its own runs. */
	readonly judge?: Harness;
}

/**
 * Claude Code through the Claude Agent SDK, with the fake servers in this process. Every session
 * starts from `settings`, and the `claude:` section of a front matter overrides them.
 */
export function claude({ id = 'claude', judge, ...given }: ClaudeOptions) {
	const settings = Settings.parse(given);
	const harness = {
		id,
		version,
		settings,
		overrides: Overrides,
		scope,
		start({ env, onRateLimit }) {
			// The temp folder is read once, when the invocation starts.
			const spell = spellIn.bind(null, tmpdir());
			const credentials = credentialsFrom(env);
			const sandbox = { credentials, onRateLimit, settings, spell };
			return {
				agent: async run => await runAgent(sandbox, run),
				judge: async run => await runJudge(sandbox, run),
				credential: secretOf(credentials),
				spell,
			};
		},
	} satisfies Harness;

	return typeof judge === 'undefined' ? harness : { ...harness, judge };
}

/** The version of the Agent SDK, which pins the version of Claude Code and so its system prompt and tools. */
async function version() {
	const entry = import.meta.resolve('@anthropic-ai/claude-agent-sdk');
	const manifest: unknown = JSON.parse(await readFile(new URL('package.json', entry), 'utf8'));
	const { version } = Manifest.parse(manifest);
	return version;
}

export { MissingCredentialsError } from './credentials.ts';
export { PluginDirectoryError, PluginFileError } from './plugin/scope.ts';
export { PluginLoadError } from './session/plugins.ts';
export type { ClaudeSettings } from './settings.ts';
