import { settleAll } from '@ascendo/adapter/settle';
import type { AgentOutcome, AgentRun, ContinuedHistory } from '@ascendo/core/harness';
import type { Codex, ThreadOptions } from '@openai/codex-sdk';
import type { Writable } from 'type-fest';

import { serveTools } from '#servers.ts';
import { codexFor, configureCodex, runTurn, threadOptions, type Sandbox } from '#session/index.ts';
import type { CodexSettings } from '#settings.ts';

import { writeHistory } from './history.ts';
import { installPlugins } from './plugins/index.ts';
import { listRollouts } from './rollouts.ts';
import { readThreads } from './threads/index.ts';

export async function runAgent(
	sandbox: Sandbox,
	{
		prompt,
		settings,
		home,
		temp,
		cwd,
		state,
		plugins,
		servers,
		continues,
		raw,
		signal,
		onTotals,
	}: AgentRun<CodexSettings>,
) {
	await using resources = new AsyncDisposableStack();
	const mcpServers = await serveTools(resources, servers);
	const { skills, config } = await installPlugins(state, plugins);
	const roots = [state];
	// The history names the skills below each earlier home. A session can run them there.
	if (typeof continues !== 'undefined' && plugins.length > 0) {
		const earlier = continues.places.map(({ state }) => state);
		const installs = await settleAll(
			earlier.map(
				async codexHome =>
					await sandbox.installs.getOrInsertComputed(
						codexHome,
						installPlugins.bind(null, codexHome, plugins),
					),
			),
		);
		roots.push(...earlier);
		for (const { skills: earlierSkills } of installs) skills.push(...earlierSkills);
	}

	const environment = await configureCodex(
		sandbox,
		{ home, state, roots },
		{ ...config, mcp_servers: mcpServers },
		settings,
	);

	const codex = codexFor(environment, temp);
	const options = threadOptions(settings, cwd, settings.webSearchMode);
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
	if (turn.unfinished) outcome.unrecorded = true;
	if (typeof main === 'string') outcome.main = main;
	if (typeof turn.totals === 'undefined') return outcome;
	outcome.totals = turn.totals;
	outcome.delegated = { usage: delegated };

	return outcome;
}

/** A new thread or the resumed thread in a rollout of its own. It also returns that rollout. */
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
