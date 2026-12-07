import { mkdir, rm } from 'node:fs/promises';
import { dirname } from 'node:path';

import type { AgentOutcome, AgentRun } from '@ascendo/core/adapter';
import type { Codex, ThreadOptions } from '@openai/codex-sdk';
import type { Writable } from 'type-fest';

import {
	codexFor,
	codexHomeOf,
	runTurn,
	sessionSettings,
	threadOptions,
	type Sandbox,
} from '#session/index.ts';

import { invokedOf } from './invoked.ts';
import { mentionedSkills } from './mentions.ts';
import { sessionReads } from './observed.ts';
import { installPlugins } from './plugins/index.ts';
import { recordingOf, restoreRecording, type SessionPlace } from './recording.ts';
import { readRollouts } from './rollouts.ts';
import { ServedTools } from './servers.ts';
import { normalizeItems } from './transcript.ts';

export async function runAgent(
	sandbox: Sandbox,
	{
		prompt,
		overrides,
		home,
		cwd,
		plugins,
		servers,
		continues,
		record,
		raw,
		signal,
		onTotals,
	}: AgentRun,
) {
	await using served = await ServedTools.open(servers);
	await using codexHome = await CodexHome.empty(home);
	const place = { home, codexHome: codexHome.path, cwd, plugins };

	const { skills, config } = await installPlugins(codexHome.path, plugins, sandbox.manifests);
	const codex = await codexFor(sandbox, home, { ...config, mcp_servers: served.config });

	const settings = sessionSettings(sandbox, overrides);
	const options = threadOptions(settings, cwd, 'workspace-write');
	const { thread, restored } = await threadFor(codex, options, place, continues);

	const turn = await runTurn({
		sandbox,
		thread,
		prompt,
		model: settings.model,
		raw,
		signal,
		onTotals,
	});

	const rollouts = await readRollouts(codexHome.path);
	const { skills: mentioned, whole } = mentionedSkills(
		prompt,
		skills,
		plugins.map(({ name }) => name),
	);
	const outcome: Writable<AgentOutcome> = {
		messages: normalizeItems(prompt, turn.items),
		invoked: invokedOf(
			{ skills, ignoreCase: process.platform === 'win32' },
			mentioned,
			turn.items,
		),
		session: turn.session,
		observed: {
			units: mentioned.map(({ unit }) => unit),
			whole,
			...sessionReads(rollouts, restored),
		},
	};
	if (typeof turn.totals === 'undefined') return outcome;
	outcome.totals = turn.totals;

	// Only a completed turn leaves a rollout that a later turn can continue.
	if (record && typeof turn.threadId !== 'undefined') {
		outcome.recording = recordingOf(rollouts, { ...place, thread: turn.threadId });
	}

	return outcome;
}

/**
 * A new thread or a copy of the recorded thread that the session continues. A copy keeps the
 * recording unchanged. It also returns the rollout that it starts from.
 */
async function threadFor(
	codex: Codex,
	options: ThreadOptions,
	place: SessionPlace,
	continues?: string,
) {
	if (typeof continues === 'undefined') return { thread: codex.startThread(options) };

	const { thread, restored } = await restoreRecording(continues, place);
	return { thread: codex.resumeThread(thread, options), restored };
}

/**
 * The `CODEX_HOME` of an agent session, empty at its start and removed at its end, as core does with
 * the home. An earlier session of the same home then leaves no plugin and no rollout behind.
 */
class CodexHome implements AsyncDisposable {
	readonly path: string;

	private constructor(path: string) {
		this.path = path;
	}

	static async empty(home: string) {
		const codexHome = new CodexHome(codexHomeOf(home));
		await codexHome[Symbol.asyncDispose]();
		await mkdir(codexHome.path, { recursive: true });
		return codexHome;
	}

	/** Removes `+codex/<name of the home>/` with it. */
	async [Symbol.asyncDispose]() {
		await rm(dirname(this.path), { recursive: true, force: true });
	}
}
