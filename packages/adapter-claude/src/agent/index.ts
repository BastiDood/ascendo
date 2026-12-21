import { locationsOf, scrubRecording } from '@ascendo/adapter/recording';
import type { AgentOutcome, AgentRun } from '@ascendo/core/harness';
import type { Writable } from 'type-fest';

import { runSession, sessionSettings, type Sandbox, type SessionOptions } from '#session/index.ts';
import { agentOptions } from '#settings.ts';

import { observedOf } from './observed.ts';
import { readHistories, restoreRecording } from './recording.ts';
import { ExposedServers } from './servers.ts';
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
		invocation,
		raw,
		signal,
		onTotals,
	}: AgentRun,
) {
	await using exposed = new ExposedServers(servers);
	const { allowedDomains, ...settings } = sessionSettings(sandbox, overrides);
	const options: Writable<SessionOptions['options']> = {
		...agentOptions(settings),
		cwd,
		mcpServers: exposed.configs,
		forwardSubagentText: true,
		systemPrompt: { type: 'preset', preset: 'claude_code' },
	};
	// Forked, so that the recorded session stays the same.
	if (typeof continues !== 'undefined') {
		options.resume = await restoreRecording(continues, {
			invocation,
			home,
			cwd,
			plugins,
			spell: sandbox.spell,
		});
		options.forkSession = true;
	}

	const session = await runSession({
		prompt,
		options,
		plugins,
		permissionMode: 'auto',
		allowedDomains,
		sandbox,
		home,
		temp,
		state,
		persist: true,
		signal,
		raw,
		onTotals,
	});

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
		if (typeof history !== 'undefined') {
			outcome.recording = scrubRecording(
				history.text,
				locationsOf({ invocation, home, cwd, session: started }, plugins, sandbox.spell),
			);
		}
	}

	return outcome;
}
