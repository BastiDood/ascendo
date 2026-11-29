import type { JsonObject, Writable } from 'type-fest';

import {
	prepareWorkspace,
	runAgent,
	type AgentResult,
	type AgentRun,
	type OpenServer,
	type ToolListing,
} from './agent/index.ts';
import { ofPluginArm, type Arm } from './arm.ts';
import { digestValue } from './digest/index.ts';
import type { Server, ServerStart, SessionOverrides, Turn } from './discover/index.ts';
import { restoreSession, type Recording } from './history/index.ts';
import type { Invocation } from './invocation.ts';
import type { TurnJob } from './plan/index.ts';
import type { SessionKind } from './session.ts';
import { settingsValue } from './settings.ts';
import { readDatabase } from './snapshot.ts';
import { openDatabase, restoreDatabase, type Database } from './world.ts';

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
	digest: string,
	subject: JsonObject,
) {
	return digestValue({
		harness: digests.harness,
		arm,
		plugin: ofPluginArm(arm, digests.plugin) ?? null,
		run: settingsValue(settings.run),
		servers: digests.servers,
		start: digest,
		subject,
	});
}

export interface Launch extends Pick<AgentRun, 'prompt' | 'project' | 'raw'> {
	readonly kind: Exclude<SessionKind, 'judge'>;
	readonly arm: Arm;
	readonly start: Start;
	readonly overrides: SessionOverrides;
	/** The working directory of the session key, which `Workspaces` lends. */
	readonly cwd: string;
}

export interface LaunchedSession {
	readonly cwd: string;
	readonly worlds: readonly OpenServer[];
	readonly plugin: string | undefined;
	readonly agent: AgentResult;
}

/** The working directory and the databases stay open until disposal, so that the caller can store them. */
export class Launched implements LaunchedSession, AsyncDisposable {
	readonly cwd: string;
	readonly worlds: readonly OpenServer[];
	readonly plugin: string | undefined;
	readonly agent: AgentResult;
	readonly #open: AsyncDisposableStack;

	constructor({ cwd, worlds, plugin, agent }: LaunchedSession, open: AsyncDisposableStack) {
		this.cwd = cwd;
		this.worlds = worlds;
		this.plugin = plugin;
		this.agent = agent;
		this.#open = open;
	}

	async [Symbol.asyncDispose]() {
		await this.#open.disposeAsync();
	}
}

export async function launch(
	invocation: Invocation,
	{ arm, start, overrides, cwd, ...run }: Launch,
) {
	const { settings, sandbox, signal } = invocation;
	await using disposables = new AsyncDisposableStack();

	const plugin = ofPluginArm(arm, invocation.plugin);
	const opened = await openStart(
		invocation,
		{ start, cwd, project: run.project, plugin },
		disposables,
	);
	const agent = await runAgent({
		...run,
		...opened,
		cwd,
		settings: { ...settings.run, ...overrides },
		plugin,
		sandbox,
		signal,
	});

	return new Launched({ cwd, worlds: opened.worlds, plugin, agent }, disposables.move());
}

/** Where a session opens: its start, its working directory, and its plugin. */
interface Opening {
	readonly start: Start;
	readonly cwd: string;
	readonly project: string;
	readonly plugin: string | undefined;
}

async function openStart(
	{ templates, listings, sandbox }: Invocation,
	{ start, cwd, project, plugin }: Opening,
	disposables: AsyncDisposableStack,
) {
	switch (start.kind) {
		case 'world': {
			disposables.use(await prepareWorkspace(cwd, start.workspace));
			const worlds = await Promise.all(
				start.world.map(async server => {
					const template = await templates.get(server.server);
					const db = openDatabase(template, server.inserts);
					return openServer(disposables, server, db, listings.get(server.server));
				}),
			);

			return { worlds };
		}
		case 'recording': {
			const { recording } = start;
			disposables.use(await prepareWorkspace(cwd, recording.workspace));
			const [session, worlds] = await Promise.all([
				restoreSession(recording.directory, {
					config: sandbox.config,
					project,
					cwd,
					plugin,
				}),
				Promise.all(
					start.world.map(async server => {
						// `readRecording` checked that the recording holds a database for every server.
						const snapshot = await readDatabase(recording.directory, server.server.id);
						const db = restoreDatabase(snapshot);
						return openServer(disposables, server, db, listings.get(server.server));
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
	db: Database,
	listing: ToolListing,
) {
	disposables.use(db.$client);
	return { id, tools, listing, db };
}
