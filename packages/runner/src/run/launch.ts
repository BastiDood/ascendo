import { settleAll, settledValue } from '@ascendo/adapter/settle';

import { prepareHome, runAgent, type AgentResult, type AgentRun } from './agent/index.ts';
import type { Start } from './chain.ts';
import type { Condition } from './condition.ts';
import { ownOverrides, type Overrides } from './discover/index.ts';
import { readSession } from './history/index.ts';
import type { SessionPaths } from './homes.ts';
import type { Invocation, ObservedCopy } from './invocation.ts';
import { loadedPlugins } from './plugin/set.ts';
import type { OpenServer } from './servers/index.ts';
import type { SessionKind } from './session.ts';
import { readDatabase } from './snapshot.ts';

export interface Launch extends Pick<AgentRun, 'prompt' | 'raw'> {
	readonly kind: Exclude<SessionKind, 'judge'>;
	readonly condition: Condition;
	readonly start: Start;
	readonly overrides: Overrides;
	/** The private directories of the Session. */
	readonly paths: SessionPaths;
	/** The plugins that the plugin condition loads; the baseline condition loads none of them. */
	readonly plugins: readonly string[];
}

export interface Launched extends Pick<SessionPaths, 'home' | 'cwd' | 'state'> {
	readonly worlds: readonly OpenServer[];
	readonly ddl: Record<string, string>;
	/** The harness versions behind the session: its own, then those of the turns that it continues. */
	readonly versions: readonly [string, ...string[]];
	/** The plugins that the session loaded. */
	readonly plugins: readonly ObservedCopy[];
	readonly agent: AgentResult;
}

/** The caller keeps the home and databases open through the last Store write. */
export async function launch(
	invocation: Invocation,
	disposables: AsyncDisposableStack,
	{ condition, start, overrides, paths, plugins: set, ...run }: Launch,
) {
	const plugins = loadedPlugins(invocation.plugins, condition, set);
	const opened = await openStart(invocation, disposables, { start, paths });
	const { settings, versions, sandbox, signal } = invocation;
	const agent = await runAgent({
		...run,
		...opened,
		...paths,
		invocation: invocation.directory,
		overrides: ownOverrides(overrides, settings.run.harness),
		plugins,
		sandbox,
		signal,
	});

	return {
		...paths,
		worlds: opened.worlds,
		ddl: opened.ddl,
		versions: versionsOf(start, versions.run),
		plugins,
		agent,
	} satisfies Launched;
}

function versionsOf(start: Start, version: string): readonly [string, ...string[]] {
	switch (start.kind) {
		case 'world':
			return [version];
		case 'recording':
			return [version, ...start.recording.versions.filter(own => own !== version)];
	}
}

async function openStart(
	{ templates, listings }: Invocation,
	disposables: AsyncDisposableStack,
	{ start, paths }: Opening,
) {
	const { workspace } = start.kind === 'world' ? start : start.recording;
	await prepareHome(disposables, paths, workspace?.directory);
	const before = workspace?.hashes ?? new Map<string, string>();

	switch (start.kind) {
		case 'world': {
			const definitions = new Map<string, string>();
			const worlds = await settleAll(
				start.world.map(async ({ server, tools, inserts }) => {
					const { bytes, ddl } = await templates.get(server);
					if (typeof ddl !== 'undefined') definitions.set(server.id, ddl);

					const database = server.database.open(disposables, bytes, inserts);
					return { server, tools, database, listing: listings.get(server) };
				}),
			);

			return { worlds, before, ddl: Object.fromEntries(definitions) };
		}

		case 'recording': {
			const { recording } = start;
			const [session, worlds] = await Promise.allSettled([
				readSession(recording.directory),
				settleAll(
					start.world.map(async ({ server, tools }) => {
						// The Recording holds a database for every Fake Server.
						const snapshot = await readDatabase(recording.directory, server.id);
						const database = server.database.open(disposables, snapshot);
						return { server, tools, database, listing: listings.get(server) };
					}),
				),
			]);

			return {
				worlds: settledValue(worlds),
				ddl: recording.ddl,
				before,
				resume: { recording: settledValue(session), carried: recording.carried },
			};
		}
	}
}

/** Where a session opens: its start and its home. */
interface Opening {
	readonly start: Start;
	readonly paths: SessionPaths;
}
