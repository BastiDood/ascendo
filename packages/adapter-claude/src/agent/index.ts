import type { AgentOutcome, AgentRun } from '@ascendo/core/harness';
import type { Writable } from 'type-fest';

import { runSession, sessionSettings, type Sandbox, type SessionOptions } from '#session/index.ts';
import { agentOptions } from '#settings.ts';

import { observedOf } from './observed.ts';
import { lostReasoning } from './reasoning.ts';
import { movedWorkspace, readHistories, writeHistory } from './recording.ts';
import { exposeServers } from './servers.ts';
import { normalizeMessages } from './transcript.ts';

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
	const { allowedDomains, ...settings } = sessionSettings(sandbox, overrides);
	const options: Writable<SessionOptions['options']> = {
		...agentOptions(settings),
		cwd,
		mcpServers: exposeServers(resources, servers),
		forwardSubagentText: true,
		systemPrompt: { type: 'preset', preset: 'claude_code' },
	};
	// Forked, so that the recorded session stays the same.
	if (typeof continues !== 'undefined') {
		await writeHistory(home, continues);
		options.resume = continues.id;
		options.forkSession = true;
	}

	const run: Writable<Extract<SessionOptions, { kind: 'agent' }>> = {
		prompt,
		options,
		plugins,
		kind: 'agent',
		sandbox,
		home,
		temp,
		state,
		signal,
		raw,
		onTotals,
	};
	if (typeof allowedDomains !== 'undefined') run.allowedDomains = allowedDomains;
	if (typeof continues !== 'undefined') run.context = movedWorkspace(continues.places, cwd);

	const session = await runSession(run);
	const started = session.init?.session_id;
	const histories =
		typeof started === 'undefined' ? [] : await readHistories(home, started, record);

	const outcome: Writable<AgentOutcome> = {
		histories,
		messages: normalizeMessages(prompt, session.messages),
		...observedOf({ ...session, prompt }, plugins),
		session: session.description,
	};
	if (typeof started === 'string') outcome.main = started;
	if (typeof session.totals !== 'undefined') outcome.totals = session.totals;
	if (record && typeof started !== 'undefined') {
		const history = histories.find(({ id }) => id === started);
		if (typeof history !== 'undefined') outcome.recording = history;
	}
	if (
		typeof continues !== 'undefined' &&
		lostReasoning(session.messages.filter(message => message.type === 'assistant'))
	) {
		outcome.lostReasoning = true;
	}

	return outcome;
}
