import type { AgentOutcome, AgentRun } from '@ascendo/core/adapter';
import type { Writable } from 'type-fest';

import { readRecording, restoreRecording } from './recording.ts';
import { ExposedServers } from './servers.ts';
import {
	describeSession,
	reportedTotals,
	runSession,
	type Sandbox,
	type SessionOptions,
} from './session.ts';
import { normalizeMessages } from './transcript.ts';
import { skillsOf, triggersOf } from './triggers.ts';

export async function runAgent(
	sandbox: Sandbox,
	{
		prompt,
		settings,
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
		...settings,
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
		options.resume = await restoreRecording(continues, { home, cwd, plugins });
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
		skills: skillsOf(session),
		triggers: triggersOf(
			session,
			plugins.map(({ root }) => root),
		),
		session: describeSession(session),
	};
	if (typeof session.result !== 'undefined') outcome.totals = reportedTotals(session.result);

	const started = session.init?.session_id;
	if (record && typeof started !== 'undefined') {
		outcome.recording = await readRecording({ home, cwd, session: started, plugins });
	}

	return outcome;
}
