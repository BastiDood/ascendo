import type { JsonObject } from 'type-fest';

import type { Condition } from './condition.ts';
import { digestValue } from './digest/index.ts';
import { ownOverrides, type Case, type ServerStart, type Turn } from './discover/index.ts';
import type { Generation } from './generation.ts';
import type { Recording } from './history/index.ts';
import type { Invocation } from './invocation.ts';
import type { Chain, TurnJob } from './plan/index.ts';
import { loadedPlugins, surfaceDigests } from './plugin/set.ts';
import type { Server } from './servers/index.ts';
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

/** The start of a session that continues a turn from its recording. It gets the servers of the turn. */
export function startAfter({ turn }: TurnJob<Turn>, recording: Recording) {
	return {
		kind: 'recording',
		recording,
		world: turn.world,
		digest: recording.digest,
	} satisfies Start;
}

/**
 * A change of the stored evidence or of the Observation invalidates paid evidence. A Harness that
 * learns to normalize more does not. Older Attempts then lack what it learned.
 */
const CAPTURE_VERSION = 3;
const OBSERVATION_VERSION = 1;

/** The grade and judgement keys cover it, so that a reused generation reuses its grades and votes. */
export function sessionKey({ chain, number }: Generation) {
	return digestValue({ chain, generation: number });
}

/** The start of a session and the plugins that its plugin condition loads. */
interface KeyedStart extends Pick<Start, 'digest' | 'world'> {
	readonly plugins: readonly string[];
}

/** The chain key of the sessions of a case in a condition from `start`. */
export function caseChainKey(
	invocation: Pick<Invocation, 'settings' | 'servers' | 'plugins'>,
	{
		case: { id, prompt, overrides, plugins },
		condition,
	}: Pick<Chain<Case>, 'case' | 'condition'>,
	{ digest, world }: Pick<Start, 'digest' | 'world'>,
) {
	return chainKey(
		invocation,
		condition,
		{ digest, world, plugins },
		{
			case: id,
			prompt,
			overrides: ownOverrides(overrides, invocation.settings.run.harness),
		},
	);
}

/** The chain key of the recordings of a turn in a condition from `start`. */
export function turnChainKey(
	invocation: Pick<Invocation, 'settings' | 'servers' | 'plugins'>,
	{ turn, condition }: Pick<TurnJob<Turn>, 'turn' | 'condition'>,
	{ digest, world }: Pick<Start, 'digest' | 'world'>,
) {
	return chainKey(
		invocation,
		condition,
		{ digest, world, plugins: turn.plugins },
		{
			recordingFormat: 4,
			conversation: turn.conversation.id,
			turn: turn.id,
			prompt: turn.prompt,
			overrides: ownOverrides(turn.overrides, invocation.settings.run.harness),
		},
	);
}

/**
 * The key of a chain: everything that changes what a session does, except the excerpts of its plugins,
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
		capture: CAPTURE_VERSION,
		observation: OBSERVATION_VERSION,
		condition,
		plugins: surfaceDigests(loadedPlugins(copies, condition, plugins)).toArray(),
		run: settings.run,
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
