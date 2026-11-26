import type { Options } from '@anthropic-ai/claude-agent-sdk';

import type { Server, ServerStart } from '#run/discover/index.ts';
import { runSession, type SessionOptions } from '#run/session.ts';
import type { Database } from '#run/world.ts';

import { diffHashes } from './changes.ts';
import { createFakeServer, type ToolListing } from './fake/server.ts';
import { skillsOf, triggersOf } from './triggers.ts';
import { hashFiles } from './workspace.ts';

/** A fake server of one session: its tools with their faults, and its database. */
export interface OpenServer {
	readonly id: string;
	readonly tools: ServerStart<Server>['tools'];
	readonly listing: ToolListing;
	readonly db: Database;
}

export interface AgentRun extends Pick<
	SessionOptions,
	'sandbox' | 'kind' | 'project' | 'signal' | 'raw'
> {
	readonly prompt: string;
	readonly settings: Pick<Options, 'model' | 'effort' | 'thinking' | 'maxTurns' | 'maxBudgetUsd'>;
	/** The working directory, which the caller prepares and deletes. */
	readonly cwd: string;
	readonly worlds: readonly OpenServer[];
	/** The plugin under test; absent in the baseline arm. */
	readonly plugin: string | undefined;
	/** Forked, so that the recorded session in the config directory stays the same. */
	readonly resume?: string;
}

export async function runAgent({
	prompt,
	settings,
	cwd,
	worlds,
	plugin,
	resume,
	signal,
	...session
}: AgentRun) {
	await using fakeServers = new AsyncDisposableStack();
	const toolFailure = new AbortController();
	const fakes = worlds.map(world => {
		const { config, calls } = createFakeServer({
			...world,
			onFailure(error) {
				toolFailure.abort(error);
			},
		});
		fakeServers.defer(async () => {
			await config.instance.close();
		});

		return { id: world.id, config, calls };
	});

	const options: SessionOptions['options'] = {
		...settings,
		cwd,
		mcpServers: Object.fromEntries(fakes.map(({ id, config }) => [id, config])),
		systemPrompt: { type: 'preset', preset: 'claude_code' },
		permissionMode: 'auto',
	};
	if (typeof plugin !== 'undefined') options.plugins = [{ type: 'local', path: plugin }];
	if (typeof resume !== 'undefined') {
		options.resume = resume;
		options.forkSession = true;
	}

	const before = await hashFiles(cwd);
	// The first tool failure ends the session, and its error becomes the error of the run.
	const result = await runSession({
		...session,
		prompt,
		options,
		signal: AbortSignal.any([signal, toolFailure.signal]),
	});
	toolFailure.signal.throwIfAborted();
	const after = await hashFiles(cwd);

	const triggers = typeof plugin === 'undefined' ? [] : triggersOf(result, plugin);
	return {
		session: result,
		triggers,
		skills: skillsOf(result),
		changes: diffHashes(before, after),
		calls: Object.fromEntries(fakes.map(({ id, calls }) => [id, Object.fromEntries(calls)])),
	};
}

export type AgentResult = Awaited<ReturnType<typeof runAgent>>;

export { listTools, type ToolListing } from './fake/server.ts';
export { prepareWorkspace } from './workspace.ts';
