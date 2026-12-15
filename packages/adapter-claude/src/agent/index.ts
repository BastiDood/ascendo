import type { AgentOutcome, AgentRun } from '@ascendo/core/adapter';
import type { Writable } from 'type-fest';

import { runSession, sessionSettings, type Sandbox, type SessionOptions } from '#session/index.ts';
import { agentOptions } from '#settings.ts';

import { observedOf } from './observed.ts';
import { readRecording, restoreRecording } from './recording.ts';
import { ExposedServers } from './servers.ts';
import { normalizeMessages } from './transcript.ts';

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
	await using exposed = new ExposedServers(servers);
	const options: Writable<SessionOptions['options']> = {
		...agentOptions(sessionSettings(sandbox, overrides)),
		cwd,
		mcpServers: exposed.configs,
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
		sandbox,
		home,
		state,
		persist: record,
		signal,
		raw,
		onTotals,
	});

	const outcome: Writable<AgentOutcome> = {
		messages: normalizeMessages(prompt, session.messages),
		...observedOf({ ...session, prompt }, plugins),
		session: session.description,
	};
	if (typeof session.totals !== 'undefined') outcome.totals = session.totals;

	const started = session.init?.session_id;
	if (record && typeof started !== 'undefined') {
		outcome.recording = await readRecording({
			invocation,
			home,
			cwd,
			session: started,
			plugins,
			spell: sandbox.spell,
		});
	}

	return outcome;
}
