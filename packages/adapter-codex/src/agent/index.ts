import type { AgentOutcome, AgentRun } from '@ascendo/core/adapter';
import type { Codex, ThreadOptions } from '@openai/codex-sdk';
import type { Writable } from 'type-fest';

import { codexFor, runTurn, sessionSettings, threadOptions, type Sandbox } from '#session/index.ts';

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
		state,
		plugins,
		servers,
		continues,
		record,
		invocation,
		raw,
		signal,
		onTotals,
	}: AgentRun,
) {
	await using served = await ServedTools.open(servers);
	// `CODEX_HOME` is the state directory, which core empties before the session and removes after it.
	const place = { invocation, home, codexHome: state, cwd, plugins };

	const { skills, config } = await installPlugins(state, plugins, sandbox.manifests);
	const settings = sessionSettings(sandbox, overrides);
	const codex = await codexFor(
		sandbox,
		{ home, state },
		{ ...config, mcp_servers: served.config },
		settings,
	);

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

	const rollouts = await readRollouts(state);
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
			excerpts: mentioned.map(({ excerpt }) => excerpt),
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
