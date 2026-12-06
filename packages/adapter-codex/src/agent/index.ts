import { mkdir, rm } from 'node:fs/promises';
import { dirname } from 'node:path';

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
import { installPlugins } from './plugins/index.ts';
import { readRecording, restoreRecording } from './recording.ts';
import { ServedTools } from './servers.ts';
import { normalizeItems } from './transcript.ts';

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
	await using served = await ServedTools.open(servers);
	await using codexHome = await CodexHome.empty(home);
	const place = { home, codexHome: codexHome.path, cwd, plugins };

	const { installed, config } = await installPlugins(codexHome.path, plugins);
	const codex = await codexFor(sandbox, place, { ...config, mcp_servers: served.config });

	const settings = sessionSettings(sandbox, overrides);
	const options = threadOptions(settings, cwd, 'workspace-write');
	// A copy, so that the recorded thread stays the same.
	const thread =
		typeof continues === 'undefined'
			? codex.startThread(options)
			: codex.resumeThread(await restoreRecording(continues, place), options);

	const turn = await runTurn({
		sandbox,
		thread,
		prompt,
		model: settings.model,
		raw,
		signal,
		onTotals,
	});

	const outcome: Writable<AgentOutcome> = {
		messages: normalizeItems(prompt, turn.items),
		invoked: invokedOf(
			{ plugins: installed, ignoreCase: process.platform === 'win32' },
			turn.items,
		),
		session: turn.session,
		observed: { units: [], whole: [], calls: [], outputs: [], opaque: true },
	};
	if (typeof turn.totals === 'undefined') return outcome;
	outcome.totals = turn.totals;

	// Only a completed turn leaves a rollout that a later turn can continue.
	if (record && typeof turn.threadId !== 'undefined') {
		outcome.recording = await readRecording({ ...place, thread: turn.threadId });
	}

	return outcome;
}

/**
 * The `CODEX_HOME` of an agent session, empty at its start and removed at its end, as core does with
 * the home. An earlier session of the same home then leaves no plugin and no rollout behind.
 */
class CodexHome implements AsyncDisposable {
	readonly path: string;

	private constructor(path: string) {
		this.path = path;
	}

	static async empty(home: string) {
		const codexHome = new CodexHome(codexHomeOf(home));
		await codexHome[Symbol.asyncDispose]();
		await mkdir(codexHome.path, { recursive: true });
		return codexHome;
	}

	/** Removes `+codex/<name of the home>/` with it. */
	async [Symbol.asyncDispose]() {
		await rm(dirname(this.path), { recursive: true, force: true });
	}
}
