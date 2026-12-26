import type { JsonObject } from 'type-fest';

import type { Condition } from './condition.ts';
import { digestValue } from './digest/index.ts';
import type { Case, ServerStart, Turn } from './discover/index.ts';
import type { Invocation } from './invocation.ts';
import type { Chain, TurnJob } from './plan/index.ts';
import { loadedPlugins, surfaceDigests } from './plugin/index.ts';
import type { ResumeData } from './resume.ts';
import type { Server } from './servers/index.ts';
import type { Overrides } from './settings.ts';
import { startCopyOf, type StartCopy, type StartOrigin } from './starts.ts';
import type { StoredEntry, StoredEvidence } from './store.ts';

export interface WorldStart extends StartCopy {
	readonly kind: 'world';
	readonly world: readonly ServerStart<Server>[];
}

/**
 * A recorded turn. The world of the conversation still supplies the faults. The sessions that any
 * machine stored below it count. Only `LocalStart` can start another one.
 */
export interface TurnStart {
	readonly kind: 'turn';
	readonly job: TurnJob<Turn>;
	/** The start of the recorded session itself. */
	readonly origin: Start;
	readonly entry: StoredEntry;
	readonly world: readonly ServerStart<Server>[];
	/** The ID of the recorded session. Sessions that continue different recordings never mix. */
	readonly digest: string;
}

export type Start = WorldStart | TurnStart;

/** A recorded turn that this machine can continue. */
export interface LocalStart extends TurnStart {
	readonly resume: ResumeData;
}

/** The start of a session that can run. */
export type OpenStart = WorldStart | LocalStart;

/** The start of a session that continues no turn: the world of its servers and the copy of its origin. */
export function worldStart(
	starts: Invocation['starts'],
	origin: StartOrigin,
	world: readonly ServerStart<Server>[],
) {
	return { kind: 'world', world, ...startCopyOf(starts, origin) } satisfies Start;
}

/** The versions behind a session. Its own comes first. Those of the turns that it continues follow. */
export function versionsOf(start: Start, version: string) {
	const others = new Set<string>();
	for (const { entry } of turnsBefore(start)) {
		for (const own of entry.session.versions) if (own !== version) others.add(own);
	}
	return [version, ...others] as const;
}

/** Only complete Evidence can rebuild a Workspace. */
export function withEvidence(
	earlier: readonly StoredEvidence[] | undefined,
	{ evidence }: Pick<StoredEntry, 'evidence'>,
) {
	if (typeof earlier === 'undefined' || typeof evidence === 'undefined') return;
	return [...earlier, evidence];
}

/** The turns that a session continues, the nearest first. */
export function* turnsBefore(start: Start) {
	for (let own = start; own.kind === 'turn'; own = own.origin) yield own;
}

/**
 * A change of the stored evidence or of the Observation invalidates paid evidence. A Harness that
 * learns to normalize more does not. Older sessions then lack what it learned.
 */
const CAPTURE_VERSION = 5;
const OBSERVATION_VERSION = 1;

/** The start of a session and the plugins that its plugin condition loads. */
interface KeyedStart extends Pick<Start, 'digest' | 'world'> {
	readonly plugins: readonly string[];
	readonly overrides: Overrides;
}

/** The chain key of the sessions of a case in a condition from `start`. */
export function caseChainKey(
	invocation: Pick<Invocation, 'agentSettings' | 'servers' | 'plugins'>,
	{
		case: { id, prompt, overrides, plugins },
		condition,
	}: Pick<Chain<Case>, 'case' | 'condition'>,
	{ digest, world }: Pick<Start, 'digest' | 'world'>,
) {
	return chainKey(
		invocation,
		condition,
		{ digest, world, plugins, overrides },
		{
			case: id,
			prompt,
		},
	);
}

/** The chain key of the recorded sessions of a turn in a condition from `start`. */
export function turnChainKey(
	invocation: Pick<Invocation, 'agentSettings' | 'servers' | 'plugins'>,
	{ turn, condition }: Pick<TurnJob<Turn>, 'turn' | 'condition'>,
	{ digest, world }: Pick<Start, 'digest' | 'world'>,
) {
	return chainKey(
		invocation,
		condition,
		{ digest, world, plugins: turn.plugins, overrides: turn.overrides },
		{
			conversation: turn.conversation.id,
			turn: turn.id,
			prompt: turn.prompt,
		},
	);
}

/**
 * The key of a chain covers everything that changes what a session does besides the on-demand
 * excerpts and the tool handlers. The reuse rule checks those by what the sessions of the chain
 * reached. Each plugin counts with its surface digest in the set and its scope digest so that no
 * observation of another shape of the scope is reused. Each server of the world counts with its
 * digest. An edit of a server outside the world thus reuses the chain.
 */
export function chainKey(
	{
		agentSettings,
		servers,
		plugins: copies,
	}: Pick<Invocation, 'agentSettings' | 'servers' | 'plugins'>,
	condition: Condition,
	{ digest, world, plugins, overrides }: KeyedStart,
	subject: JsonObject,
) {
	return digestValue({
		capture: CAPTURE_VERSION,
		observation: OBSERVATION_VERSION,
		condition,
		plugins: surfaceDigests(
			loadedPlugins(copies, condition, plugins).map(({ digests }) => digests),
		).toArray(),
		run: agentSettings.get(overrides),
		servers: serverDigests(servers, world, 'digest'),
		start: digest,
		subject,
	});
}

/** The ID and the digest of each server of `world` in the order of `world`. */
export function serverDigests(
	servers: Invocation['servers'],
	world: Start['world'],
	field: 'digest' | 'full',
) {
	return world.map(({ server: { id } }) => {
		const digested = servers.get(id);
		if (typeof digested === 'undefined') {
			throw new TypeError(`The suite has no digest of server \`${id}\`.`);
		}
		return [id, digested[field]] as const;
	});
}
