import type { AgentOutcome, AgentRun, Invoked } from '@ascendo/core/harness';
import type { Codex, ThreadOptions } from '@openai/codex-sdk';
import type { Writable } from 'type-fest';

import { codexFor, runTurn, sessionSettings, threadOptions, type Sandbox } from '#session/index.ts';

import { invokedOf } from './invoked.ts';
import { mentionedSkills } from './mentions.ts';
import { sessionReads } from './observed.ts';
import { installPlugins } from './plugins/index.ts';
import { recordingOf, restoreRecording, type SessionPlace } from './recording.ts';
import { readRollouts } from './rollouts.ts';
import { serveTools } from './servers.ts';
import { normalizeItems } from './transcript.ts';

export async function runAgent(
	sandbox: Sandbox,
	{
		prompt,
		overrides,
		home,
		temp,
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
	await using resources = new AsyncDisposableStack();
	const mcpServers = await serveTools(resources, servers);
	// `CODEX_HOME` is the state directory, which the Runner empties before the session and removes after it.
	const place = { invocation, home, codexHome: state, cwd, plugins };
	const { skills, config } = await installPlugins(sandbox.manifests, state, plugins);
	const settings = sessionSettings(sandbox, overrides);
	const codex = await codexFor(
		sandbox,
		{ home, state, temp },
		{ ...config, mcp_servers: mcpServers },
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

	const main = turn.threadId;
	const { histories, children, observed } = sessionReads(rollouts, main, restored);
	const places = { skills, ignoreCase: process.platform === 'win32' };
	const invoked: Invoked[] = [];
	for (const skill of invokedOf(
		places,
		mentioned,
		turn.items.values().filter(item => item.type === 'command_execution'),
	)) {
		invoked.push(typeof main === 'undefined' ? skill : { ...skill, threadId: main });
	}

	for (const [threadId, commands] of children) {
		for (const skill of invokedOf(places, [], commands)) invoked.push({ ...skill, threadId });
	}

	const outcome: Writable<AgentOutcome> = {
		histories,
		invoked,
		messages: normalizeItems(prompt, turn.items),

		session: turn.session,
		observed: {
			excerpts: mentioned.map(({ excerpt }) => excerpt),
			whole,
			...observed,
		},
	};
	if (typeof main === 'string') outcome.main = main;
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
