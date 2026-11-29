import type { Options } from '@anthropic-ai/claude-agent-sdk';
import type { Writable } from 'type-fest';

import type { Server, ServerStart } from '#run/discover/index.ts';
import { runSession, type SessionOptions, type Totals } from '#run/session.ts';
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
	/** The directories of the plugins under test; none in the baseline arm. */
	readonly plugins: readonly string[];
	/** Forked, so that the recorded session in the config directory stays the same. */
	readonly resume?: Resume;
}

/** A recorded session to continue, with the totals that its transcript carries. */
export interface Resume {
	readonly session: string;
	readonly carried: Totals;
}

export async function runAgent({
	prompt,
	settings,
	cwd,
	worlds,
	plugins,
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
	// The fakes of the suite replace the MCP servers that the plugins declare.
	if (plugins.length > 0) {
		options.plugins = plugins.map(path => ({ type: 'local', path, skipMcpDiscovery: true }));
	}
	if (typeof resume !== 'undefined') {
		options.resume = resume.session;
		options.forkSession = true;
	}

	const before = await hashFiles(cwd);
	// The first tool failure ends the session, and its error becomes the error of the run.
	const sessionOptions: Writable<SessionOptions> = {
		...session,
		prompt,
		options,
		signal: AbortSignal.any([signal, toolFailure.signal]),
	};
	if (typeof resume !== 'undefined') sessionOptions.carried = resume.carried;
	const result = await runSession(sessionOptions);
	toolFailure.signal.throwIfAborted();
	const after = await hashFiles(cwd);

	const triggers = triggersOf(result, plugins);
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
