import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { ProcessHarness } from '@ascendo/core/adapter';
import { z } from 'zod';

import { runAgent } from './agent.ts';
import { credentialsFrom } from './credentials.ts';
import { runJudge } from './judge.ts';
import { resumeRecording } from './recording.ts';
import { spell } from './spellings.ts';

// The installed Agent SDK has a version, or the installation is broken.
const Manifest = z.object({ version: z.string() });

/** Claude Code through the Claude Agent SDK, which reaches the fake servers in this process. */
export const CLAUDE = {
	reach: 'process',
	version,
	async start({ env, config, onRateLimit }) {
		const credentials = credentialsFrom(env);
		// Every session of the invocation shares one home, which exists before the first one starts.
		const home = join(config, 'home');
		await mkdir(home);

		const sandbox = { credentials, config, home, onRateLimit };
		return {
			agent: async run => await runAgent(sandbox, run),
			judge: async run => await runJudge(sandbox, run),
			resume: async (recording, target) => await resumeRecording(config, recording, target),
			spell,
		};
	},
} satisfies ProcessHarness;

/** The version of the Agent SDK, which pins the version of Claude Code and so its system prompt and tools. */
async function version() {
	const entry = import.meta.resolve('@anthropic-ai/claude-agent-sdk');
	const manifest: unknown = JSON.parse(await readFile(new URL('package.json', entry), 'utf8'));
	const { version: installed } = Manifest.parse(manifest);
	return installed;
}

export { MissingCredentialsError } from './credentials.ts';
