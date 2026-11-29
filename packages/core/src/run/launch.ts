import type { JsonObject, Writable } from 'type-fest';

import type { ResumeTarget } from '#adapter/harness.ts';

import {
	prepareHome,
	runAgent,
	type AgentResult,
	type AgentRun,
	type OpenServer,
	type ToolListing,
} from './agent/index.ts';
import { ofPluginArm, type Arm } from './arm.ts';
import { openDatabase, restoreDatabase, type Database } from './database.ts';
import { digestValue } from './digest/index.ts';
import type { Server, ServerStart, SessionOverrides, Turn } from './discover/index.ts';
import { readSession, type Recording } from './history/index.ts';
import type { SessionPaths } from './homes.ts';
import type { Invocation } from './invocation.ts';
import type { TurnJob } from './plan/index.ts';
import type { Plugin } from './plugin/index.ts';
import type { SessionKind } from './session.ts';
import { settingsValue } from './settings.ts';
import { readDatabase } from './snapshot.ts';

export interface WorldStart {
	readonly kind: 'world';
	readonly world: readonly ServerStart<Server>[];
	readonly workspace?: string;
	readonly digest: string;
}

/** The world of the conversation still supplies the faults; the databases come from the recording. */
export interface RecordingStart {
	readonly kind: 'recording';
	readonly recording: Recording;
	readonly world: readonly ServerStart<Server>[];
	readonly digest: string;
}

export type Start = WorldStart | RecordingStart;

/** A case or a conversation, whose world and workspace start a job that continues no turn. */
export interface StartOrigin {
	readonly directory: string;
	readonly world: readonly ServerStart<Server>[];
	readonly workspace?: string;
}

export async function startOf(
	{ startDigests, recordings }: Invocation,
	origin: StartOrigin,
	previous?: TurnJob<Turn>,
) {
	if (typeof previous !== 'undefined') {
		const recording = await recordings.get(previous);
		return {
			kind: 'recording',
			recording,
			world: previous.turn.conversation.world,
			digest: recording.digest,
		} satisfies Start;
	}
	const { directory, world, workspace } = origin;
	const start: Writable<WorldStart> = {
		kind: 'world',
		world,
		digest: await startDigests.get(directory),
	};
	if (typeof workspace !== 'undefined') start.workspace = workspace;

	return start;
}

/** Everything that changes what a session does, so that a cached session is reused only for the same inputs. */
export function sessionKey(
	{ digests, settings }: Invocation,
	arm: Arm,
	{ digest, plugins }: KeyedStart,
	subject: JsonObject,
) {
	return digestValue({
		harness: digests.harness,
		arm,
		plugins: ofPluginArm(arm, inSet(digests.plugins, plugins)) ?? [],
		run: settingsValue(settings.run),
		servers: digests.servers,
		start: digest,
		subject,
	});
}

/** The start of a session and the plugins that its plugin arm loads. */
interface KeyedStart {
	readonly digest: string;
	readonly plugins: readonly string[];
}

export interface Launch extends Pick<AgentRun, 'prompt' | 'raw'> {
	readonly kind: Exclude<SessionKind, 'judge'>;
	readonly arm: Arm;
	readonly start: Start;
	readonly overrides: SessionOverrides;
	/** The home of the session key, which `Homes` lends. */
	readonly paths: SessionPaths;
	/** The plugins that the plugin arm loads; the baseline arm loads none of them. */
	readonly plugins: readonly string[];
}

export interface LaunchedSession extends SessionPaths {
	readonly worlds: readonly OpenServer[];
	/** The plugins that the session loaded. */
	readonly plugins: readonly Plugin[];
	readonly agent: AgentResult;
}

/** The home and the databases stay open until disposal, so that the caller can store them. */
export class Launched implements LaunchedSession, AsyncDisposable {
	readonly home: string;
	readonly cwd: string;
	readonly worlds: readonly OpenServer[];
	readonly plugins: readonly Plugin[];
	readonly agent: AgentResult;
	readonly #open: AsyncDisposableStack;

	constructor(
		{ home, cwd, worlds, plugins, agent }: LaunchedSession,
		open: AsyncDisposableStack,
	) {
		this.home = home;
		this.cwd = cwd;
		this.worlds = worlds;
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
	{ arm, start, overrides, paths, plugins: set, ...run }: Launch,
) {
	const { settings, sandbox, signal } = invocation;
	await using disposables = new AsyncDisposableStack();

	const plugins = ofPluginArm(arm, inSet(invocation.plugins, set)) ?? [];
	const opened = await openStart(invocation, { start, paths, plugins }, disposables);
	const agent = await runAgent({
		...run,
		...opened,
		...paths,
		settings: { ...settings.run, ...overrides },
		plugins,
		sandbox,
		signal,
	});

	return new Launched({ ...paths, worlds: opened.worlds, plugins, agent }, disposables.move());
}

/** The entry of each plugin of `set`, in set order; discovery checked that the source has each. */
function inSet<Value>(entries: ReadonlyMap<string, Value>, set: readonly string[]) {
	return set.map(name => {
		const entry = entries.get(name);
		if (typeof entry === 'undefined') {
			throw new TypeError(`The plugin source has no plugin ${name}.`);
		}
		return entry;
	});
}

async function openStart(
	{ templates, listings, sandbox, database }: Invocation,
	{ start, paths, plugins }: Opening,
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
				resumeRecording(sandbox, recording, { ...paths, plugins }),
				Promise.all(
					start.world.map(async server => {
						// `readRecording` checked that the recording holds a database for every server.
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

			return { worlds, resume: { session, carried: recording.carried } };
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

async function resumeRecording(
	{ sessions }: Invocation['sandbox'],
	{ directory }: Recording,
	target: ResumeTarget,
) {
	return await sessions.resume(await readSession(directory), target);
}

/** Where a session opens: its start, its home, and its plugins. */
interface Opening {
	readonly start: Start;
	readonly paths: SessionPaths;
	readonly plugins: readonly Plugin[];
}
