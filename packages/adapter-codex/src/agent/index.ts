import { settleAll } from '@ascendo/adapter/settle';
import type { AgentOutcome, AgentRun, ContinuedHistory, Invoked } from '@ascendo/core/harness';
import type { Codex, ThreadOptions } from '@openai/codex-sdk';
import type { Writable } from 'type-fest';

import { codexFor, runTurn, sessionSettings, threadOptions, type Sandbox } from '#session/index.ts';

import { invokedOf } from './invoked.ts';
import { mentionedSkills } from './mentions.ts';
import { sessionReads } from './observed.ts';
import { installPlugins } from './plugins/index.ts';
import { recordingOf, writeHistory } from './recording.ts';
import { listRollouts } from './rollouts.ts';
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
		raw,
		signal,
		onTotals,
	}: AgentRun,
) {
	await using resources = new AsyncDisposableStack();
	const mcpServers = await serveTools(resources, servers);
	const { skills, config } = await installPlugins(sandbox.manifests, state, plugins);
	const roots = [state];
	// The history names the skills below each recorded home. A session can run them there.
	const readable = [...skills];
	if (typeof continues !== 'undefined' && plugins.length > 0) {
		const recorded = continues.places.map(({ state }) => state);
		const installs = await settleAll(
			recorded.map(
				async codexHome =>
					await sandbox.installs.getOrInsertComputed(
						codexHome,
						async () => await installPlugins(sandbox.manifests, codexHome, plugins),
					),
			),
		);
		roots.push(...recorded);
		for (const { skills } of installs) readable.push(...skills);
	}

	const settings = sessionSettings(sandbox, overrides);
	const codex = await codexFor(
		sandbox,
		{ home, state, temp, roots },
		{ ...config, mcp_servers: mcpServers },
		settings,
	);

	const options = threadOptions(settings, cwd, 'workspace-write');
	const { thread, restored } = await threadFor(codex, options, state, continues);

	const turn = await runTurn({
		sandbox,
		thread,
		prompt,
		model: settings.model,
		raw,
		signal,
		onTotals,
	});

	const rollouts = await listRollouts(state);
	const { skills: mentioned, whole } = mentionedSkills(
		prompt,
		skills,
		plugins.map(({ name }) => name),
	);

	const main = turn.threadId;
	const { histories, children, observed, timing, delegated } = await sessionReads(
		rollouts,
		main,
		restored,
	);
	const places = { skills: readable, ignoreCase: process.platform === 'win32' };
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

		session: { ...turn.session, ...timing },
		observed: {
			excerpts: mentioned.map(({ excerpt }) => excerpt),
			whole,
			...observed,
		},
	};
	if (typeof main === 'string') outcome.main = main;
	if (typeof turn.totals === 'undefined') return outcome;
	outcome.totals = turn.totals;
	outcome.delegated = { usage: delegated };

	// Only a completed turn leaves a rollout that a later turn can continue.
	if (record && typeof turn.threadId !== 'undefined') {
		outcome.recording = recordingOf(rollouts, turn.threadId);
	}

	return outcome;
}

/** A new thread or the recorded thread in a rollout of its own. It also returns that rollout. */
async function threadFor(
	codex: Codex,
	options: ThreadOptions,
	codexHome: string,
	continues?: ContinuedHistory,
) {
	if (typeof continues === 'undefined') return { thread: codex.startThread(options) };

	const restored = await writeHistory(codexHome, continues);
	return { thread: codex.resumeThread(continues.id, options), restored };
}
