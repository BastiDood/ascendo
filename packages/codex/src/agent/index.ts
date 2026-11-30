import type { AgentOutcome, AgentRun } from '@ascendo/core/adapter';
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
import type { PluginCopies } from './plugins.ts';
import { readRecording, restoreRecording } from './recording.ts';
import { ServedTools } from './servers.ts';
import { normalizeItems } from './transcript.ts';

export { PluginCopies } from './plugins.ts';

export async function runAgent(
	sandbox: Sandbox,
	copies: PluginCopies,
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
	const { installed, config } = await copies.install(codexHomeOf(home), plugins);
	const settings = sessionSettings(sandbox, overrides);
	const codex = await codexFor(sandbox, home, { ...config, mcp_servers: served.config });
	const options = threadOptions(settings, cwd, 'workspace-write');
	// A copy, so that the recorded thread stays the same.
	const thread =
		typeof continues === 'undefined'
			? codex.startThread(options)
			: codex.resumeThread(
					await restoreRecording(continues, { home, cwd, plugins }),
					options,
				);

	const turn = await runTurn({
		thread,
		prompt,
		model: settings.model,
		raw,
		signal,
		onTotals,
		onRateLimit: sandbox.onRateLimit,
	});

	const outcome: Writable<AgentOutcome> = {
		messages: normalizeItems(prompt, turn.items),
		invoked: invokedOf(
			{ plugins: installed, ignoreCase: process.platform === 'win32' },
			turn.items,
		),
		session: turn.session,
	};
	if (typeof turn.totals === 'undefined') return outcome;
	outcome.totals = turn.totals;

	// Only a completed turn leaves a rollout that a later turn can continue.
	if (record && typeof turn.threadId !== 'undefined') {
		outcome.recording = await readRecording({ home, cwd, thread: turn.threadId, plugins });
	}

	return outcome;
}
