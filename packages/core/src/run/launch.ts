import type { JsonObject } from 'type-fest';

import {
	prepareHome,
	runAgent,
	type AgentResult,
	type AgentRun,
	type OpenServer,
	type ToolListing,
} from './agent/index.ts';
import type { Condition } from './condition.ts';
import { openDatabase, restoreDatabase, type Database } from './database.ts';
import { digestValue } from './digest/index.ts';
import type { Overrides, Server, ServerStart, Turn } from './discover/index.ts';
import type { Generation } from './generation.ts';
import { readSession, type Recording } from './history/index.ts';
import type { SessionPaths } from './homes.ts';
import type { Invocation, ObservedCopy } from './invocation.ts';
import type { TurnJob } from './plan/index.ts';
import { surfaceDigests } from './plugin/index.ts';
import type { SessionKind } from './session.ts';
import { readDatabase } from './snapshot.ts';
import { startCopyOf, type StartCopy, type StartOrigin } from './starts.ts';

export interface WorldStart extends StartCopy {
	readonly kind: 'world';
	readonly world: readonly ServerStart<Server>[];
}

/** The world of the conversation still supplies the faults; the databases come from the recording. */
export interface RecordingStart {
	readonly kind: 'recording';
	readonly recording: Recording;
	readonly world: readonly ServerStart<Server>[];
	readonly digest: string;
}

export type Start = WorldStart | RecordingStart;

/** The start of a session that continues no turn: the world of its servers and the copy of its origin. */
export function worldStart(
	starts: Invocation['starts'],
	origin: StartOrigin,
	world: readonly ServerStart<Server>[],
) {
	return { kind: 'world', world, ...startCopyOf(starts, origin) } satisfies Start;
}

/** The start of a session that continues the recording of `previous`. It gets the servers of the turn. */
export async function recordingStart(
	recordings: Invocation['recordings'],
	previous: TurnJob<Turn>,
) {
	const recording = await recordings.get(previous);
	return {
		kind: 'recording',
		recording,
		world: previous.turn.world,
		digest: recording.digest,
	} satisfies Start;
}

/**
 * The key of a chain: everything that changes what a session does, except the units of its plugins,
 * which the generations of the chain check by what their sessions observed. Each plugin counts with
 * its surface digest in the set and its scope digest, so that no observation of another shape of
 * the scope is reused. Each server of the world counts with its digest. An edit of a server outside
 * the world thus reuses the chain.
 */
export function chainKey(
	{ settings, servers, plugins: copies }: Pick<Invocation, 'settings' | 'servers' | 'plugins'>,
	condition: Condition,
	{ digest, world, plugins }: KeyedStart,
	subject: JsonObject,
) {
	return digestValue({
		condition,
		plugins: [...surfaceDigests(loadedPlugins(copies, condition, plugins))],
		run: settings.run,
		servers: serverDigests(servers, world),
		start: digest,
		subject,
	});
}

/** The grade and judgement keys cover it, so that a reused generation reuses its grades and votes. */
export function sessionKey({ chain, number }: Generation) {
	return digestValue({ chain, generation: number });
}

/** The start of a session and the plugins that its plugin condition loads. */
interface KeyedStart extends Pick<Start, 'digest' | 'world'> {
	readonly plugins: readonly string[];
}

/** The ID and the digest of each server of `world` in the order of `world`. */
export function serverDigests(servers: Invocation['servers'], world: Start['world']) {
	return world.map(({ server: { id } }) => {
		const digested = servers.get(id);
		if (typeof digested === 'undefined') {
			throw new TypeError(`The suite has no digest of server ${id}.`);
		}
		return [id, digested.digest] as const;
	});
}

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

export interface LaunchedSession extends SessionPaths {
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

/** The section of `harness` in the overrides of a front matter; none without one. */
export function ownOverrides(overrides: Overrides, harness: string) {
	return overrides[harness] ?? {};
}

/**
 * The plugins of `set` in set order, none in the baseline condition; discovery checked that the source
 * has each.
 */
function loadedPlugins(
	plugins: Invocation['plugins'],
	condition: Condition,
	set: readonly string[],
) {
	switch (condition) {
		case 'baseline':
			return [];
		case 'plugin':
			return set.map(name => {
				const plugin = plugins.get(name);
				if (typeof plugin === 'undefined') {
					throw new TypeError(`The plugin source has no plugin ${name}.`);
				}
				return plugin;
			});
	}
}

async function openStart(
	{ templates, listings, database }: Invocation,
	{ start, paths }: Opening,
	disposables: AsyncDisposableStack,
) {
	switch (start.kind) {
		case 'world': {
			disposables.use(await prepareHome(paths, start.workspace));
			const worlds = await Promise.all(
				start.world.map(async server => {
					const template = await templates.get(server.server);
					const opened = openDatabase(template, server.server, server.inserts, database);
					return openServer(disposables, server, opened, listings.get(server.server));
				}),
			);

			return { worlds };
		}
		case 'recording': {
			const { recording } = start;
			disposables.use(await prepareHome(paths, recording.workspace));
			const [session, worlds] = await Promise.all([
				readSession(recording.directory),
				Promise.all(
					start.world.map(async server => {
						// `openRecording` checked that the recording holds a database for every server.
						const snapshot = await readDatabase(recording.directory, server.server.id);
						const restored = restoreDatabase(snapshot, server.server, database);
						return openServer(
							disposables,
							server,
							restored,
							listings.get(server.server),
						);
					}),
				),
			]);

			return { worlds, resume: { recording: session, carried: recording.carried } };
		}
	}
}

function openServer(
	disposables: AsyncDisposableStack,
	{ server: { id }, tools }: ServerStart<Server>,
	database: Database,
	listing: ToolListing,
) {
	disposables.use(database);
	return { id, tools, listing, database } satisfies OpenServer;
}

/** Where a session opens: its start and its home. */
interface Opening {
	readonly start: Start;
	readonly paths: SessionPaths;
}
