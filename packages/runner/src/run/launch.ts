import { join } from 'node:path';

import { settleAll, settledValue } from '@ascendo/adapter/settle';
import type { Except } from 'type-fest';

import { prepareHome, runAgent, type AgentResult, type AgentRun } from './agent/index.ts';
import { versionsOf, type OpenStart } from './chain.ts';
import type { Condition } from './condition.ts';
import { ownOverrides, type Overrides } from './discover/index.ts';
import type { SessionPaths } from './homes.ts';
import type { Invocation, ObservedCopy } from './invocation.ts';
import { loadedPlugins } from './plugin/set.ts';
import type { OpenServer } from './servers/index.ts';
import type { SessionKind } from './session.ts';
import { readDatabase } from './snapshot.ts';
import type { StartCopy } from './starts.ts';

/** One session of a chain: a run of a case or a recorded turn. */
export interface SessionJob extends Pick<AgentRun, 'prompt'> {
	readonly chain: string;
	readonly kind: Exclude<SessionKind, 'judge'>;
	readonly condition: Condition;
	readonly start: OpenStart;
	readonly overrides: Overrides;
	/** The plugins that the plugin condition loads; the baseline condition loads none of them. */
	readonly plugins: readonly string[];
	/** The private directories of the Session. */
	readonly paths: SessionPaths;
}

interface Launch extends Except<SessionJob, 'chain'> {
	/** The directory of the raw logs. */
	readonly logs: string;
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
	{ condition, start, overrides, paths, plugins: set, logs, prompt, kind }: Launch,
) {
	const plugins = loadedPlugins(invocation.plugins, condition, set);
	const opened = await openStart(invocation, disposables, { start, paths });
	const { settings, versions, sandbox, signal } = invocation;
	const agent = await runAgent({
		kind,
		prompt,
		raw: join(logs, 'raw.jsonl'),
		...opened,
		...paths,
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

async function openStart(
	{ templates, listings }: Invocation,
	disposables: AsyncDisposableStack,
	{ start, paths }: Opening,
) {
	switch (start.kind) {
		case 'world': {
			const before = await openHome(start.workspace);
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

		case 'turn': {
			const { resume, world } = start;
			const definitions = new Map<string, string>();
			const before = await openHome(await resume.workspace());
			const [history, worlds] = await Promise.allSettled([
				resume.history(),
				settleAll(
					world.map(async ({ server, tools }) => {
						const { ddl } = await templates.get(server);
						if (typeof ddl !== 'undefined') definitions.set(server.id, ddl);

						// The resume data holds a database for every Fake Server.
						const snapshot = await readDatabase(resume.databases, server.id);
						const database = server.database.open(disposables, snapshot);
						return { server, tools, database, listing: listings.get(server) };
					}),
				),
			]);

			return {
				worlds: settledValue(worlds),
				ddl: Object.fromEntries(definitions),
				before,
				resume: { history: settledValue(history), carried: resume.carried },
			};
		}
	}

	/** Returns the hash of each file that the session finds. */
	async function openHome(workspace?: StartCopy['workspace']) {
		await prepareHome(disposables, paths, workspace?.directory);
		return workspace?.hashes ?? new Map<string, string>();
	}
}

/** Where a session opens: its start and its home. */
interface Opening {
	readonly start: OpenStart;
	readonly paths: SessionPaths;
}
