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
	/** The home of the session key, which `Homes` lends. */
	readonly paths: SessionPaths;
	/** The plugins that the plugin condition loads; the baseline condition loads none of them. */
	readonly plugins: readonly string[];
}

export interface LaunchedSession extends Pick<SessionPaths, 'home' | 'cwd' | 'state'> {
	readonly worlds: readonly OpenServer[];
	/** The harness versions behind the session: its own, then those of the turns that it continues. */
	readonly versions: readonly [string, ...string[]];
	/** The plugins that the session loaded. */
	readonly plugins: readonly ObservedCopy[];
	readonly agent: AgentResult;
}

/** The home and the databases stay open until disposal, so that the caller can store them. */
export class Launched implements LaunchedSession, AsyncDisposable {
	readonly home: string;
	readonly cwd: string;
	readonly state: string;
	readonly worlds: readonly OpenServer[];
	readonly versions: readonly [string, ...string[]];
	readonly plugins: readonly ObservedCopy[];
	readonly agent: AgentResult;
	readonly #open: AsyncDisposableStack;

	constructor(
		{ home, cwd, state, worlds, versions, plugins, agent }: LaunchedSession,
		open: AsyncDisposableStack,
	) {
		this.home = home;
		this.cwd = cwd;
		this.state = state;
		this.worlds = worlds;
		this.versions = versions;
		this.plugins = plugins;
		this.agent = agent;
		this.#open = open;
	}

	async [Symbol.asyncDispose]() {
		await this.#open.disposeAsync();
	}
}

export async function launch(
	invocation: Invocation,
	{ condition, start, overrides, paths, plugins: set, ...run }: Launch,
) {
	await using disposables = new AsyncDisposableStack();

	const plugins = loadedPlugins(invocation.plugins, condition, set);
	const opened = await openStart(invocation, { start, paths }, disposables);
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

	return new Launched(
		{
			...paths,
			worlds: opened.worlds,
			versions: versionsOf(start, versions.run),
			plugins,
			agent,
		},
		disposables.move(),
	);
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
	{ start, paths }: Opening,
	disposables: AsyncDisposableStack,
) {
	const { workspace } = start.kind === 'world' ? start : start.recording;
	disposables.use(await prepareHome(paths, workspace?.directory));
	const before = workspace?.hashes ?? new Map<string, string>();

	switch (start.kind) {
		case 'world': {
			const worlds = await Promise.all(
				start.world.map(async ({ server, tools, inserts }) => {
					const template = await templates.get(server);
					const database = disposables.use(server.database.open(template, inserts));
					return { server, tools, database, listing: listings.get(server) };
				}),
			);

			return { worlds, before };
		}
		case 'recording': {
			const { recording } = start;
			const [session, worlds] = await Promise.all([
				readSession(recording.directory),
				Promise.all(
					start.world.map(async ({ server, tools }) => {
						// The Recording holds a database for every Fake Server.
						const snapshot = await readDatabase(recording.directory, server.id);
						const database = disposables.use(server.database.open(snapshot));
						return { server, tools, database, listing: listings.get(server) };
					}),
				),
			]);

			return { worlds, before, resume: { recording: session, carried: recording.carried } };
		}
	}
}

/** Where a session opens: its start and its home. */
interface Opening {
	readonly start: Start;
	readonly paths: SessionPaths;
}
