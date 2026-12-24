import { settleAll } from '@ascendo/adapter/settle';
import type { AgentOutcome, AgentRun, ContinuedHistory } from '@ascendo/core/harness';
import type { Codex, ThreadOptions } from '@openai/codex-sdk';
import type { Writable } from 'type-fest';

import { serveTools } from '#servers.ts';
import {
	codexFor,
	configureCodex,
	runTurn,
	sessionSettings,
	threadOptions,
	type Sandbox,
} from '#session/index.ts';

import { installPlugins } from './plugins/index.ts';
import { recordingOf, writeHistory } from './recording.ts';
import { listRollouts } from './rollouts.ts';
import { readThreads } from './threads/index.ts';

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
	const { skills, config } = await installPlugins(state, plugins);
	const roots = [state];
	// The history names the skills below each recorded home. A session can run them there.
	if (typeof continues !== 'undefined' && plugins.length > 0) {
		const recorded = continues.places.map(({ state }) => state);
		const installs = await settleAll(
			recorded.map(
				async codexHome =>
					await sandbox.installs.getOrInsertComputed(
						codexHome,
						installPlugins.bind(null, codexHome, plugins),
					),
			),
		);
		roots.push(...recorded);
		for (const { skills: recordedSkills } of installs) skills.push(...recordedSkills);
	}

	const settings = sessionSettings(sandbox, overrides);
	const environment = await configureCodex(
		sandbox,
		{ home, state, roots },
		{ ...config, mcp_servers: mcpServers },
		settings,
	);

	const codex = codexFor(environment, temp);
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
	const { threadId: main } = turn;
	const { histories, invoked, timing, delegated } = await readThreads({
		rollouts,
		restored,
		main,
		places: { skills, ignoreCase: process.platform === 'win32' },
	});

	const outcome: Writable<AgentOutcome> = {
		histories,
		invoked,
		session: { ...turn.session, ...timing },
	};
	if (typeof main === 'string') outcome.main = main;
	if (typeof turn.totals === 'undefined') return outcome;
	outcome.totals = turn.totals;
	outcome.delegated = { usage: delegated };

	// Only a completed turn leaves a rollout that a later turn can continue.
	if (record && typeof main !== 'undefined') {
		outcome.recording = recordingOf(rollouts, main);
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
