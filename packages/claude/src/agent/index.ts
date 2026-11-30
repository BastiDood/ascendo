import type { AgentOutcome, AgentRun } from '@ascendo/core/adapter';
import type { Writable } from 'type-fest';

import { runSession, sessionSettings, type Sandbox, type SessionOptions } from '#session/index.ts';

import { readRecording, restoreRecording } from './recording.ts';
import { ExposedServers } from './servers.ts';
import { normalizeMessages } from './transcript.ts';
import { invokedOf } from './triggers.ts';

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
	await using exposed = new ExposedServers(servers);
	const options: Writable<SessionOptions['options']> = {
		...sessionSettings(sandbox, overrides),
		cwd,
		mcpServers: exposed.configs,
		systemPrompt: { type: 'preset', preset: 'claude_code' },
		permissionMode: 'auto',
	};
	// The fakes of the suite replace the MCP servers that the plugins declare.
	if (plugins.length > 0) {
		options.plugins = plugins.map(({ root }) => ({
			type: 'local',
			path: root,
			skipMcpDiscovery: true,
		}));
	}
	// Forked, so that the recorded session stays the same.
	if (typeof continues !== 'undefined') {
		options.resume = await restoreRecording(continues, {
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
		sandbox,
		home,
		persist: record,
		signal,
		raw,
		onTotals,
	});

	const outcome: Writable<AgentOutcome> = {
		messages: normalizeMessages(prompt, session.messages),
		invoked: invokedOf(session),
		session: session.description,
	};
	if (typeof session.totals !== 'undefined') outcome.totals = session.totals;

	const started = session.init?.session_id;
	if (record && typeof started !== 'undefined') {
		outcome.recording = await readRecording({
			home,
			cwd,
			session: started,
			plugins,
			spell: sandbox.spell,
		});
	}

	return outcome;
}
