import { ObservedDigests, type Reuse } from '@ascendo/reporter';
import { ascending, least } from 'd3-array';

import { filesAmong, type FilePattern, type PluginDigests } from '#plugins/index.ts';
import type { Observed } from '#run/conversation/send/capture/observe/index.ts';

export {
	Pessimization as StoredPessimization,
	Disclosure as StoredDisclosure,
} from '@ascendo/reporter';
export { ObservedDigests };
export type { Reuse };

/** A stored session as the reuse rule reads it. */
export interface ReusableSession {
	readonly id: string;
	/** An ISO instant. */
	readonly startedAt: string;
	/** It ended without an error. */
	readonly completed: boolean;
	/** The digest that every dependency had when the session ran, whether the session reached it or not. */
	readonly state: Readonly<Record<string, string>>;
	/** The dependencies that the session reached. */
	readonly observed: ObservedDigests;
}

/** What the store holds of one chain. */
export interface StoredChain<Session extends ReusableSession = ReusableSession> {
	readonly sessions: readonly Session[];
	/** The dependencies that deleted sessions of the chain reached. */
	readonly reached: ReadonlySet<string>;
	/** The IDs of the unreadable sessions. What they reached is unknown. */
	readonly broken: readonly string[];
}

/** The current digest of each dependency (see `observationDigests`). */
export type CurrentDigests = ReadonlyMap<string, string>;

/** What `triggers` of a Case declares. */
export interface DeclaredUse {
	/** Everything that the current plugins have of it. */
	readonly dependencies: ReadonlySet<string>;
	/** The patterns of its files. A plugin that lost such a file no longer has a dependency for it. */
	readonly files: readonly FilePattern[];
}

/**
 * A Case uses what its `triggers` declare even if none of its sessions did yet. That includes a file that
 * the state of a session or one of `others` lists and that the plugin no longer has. `others` are the
 * states of the attempts that never got the message.
 */
export function withDeclared<Session extends ReusableSession>(
	{ sessions, reached, broken }: StoredChain<Session>,
	{ dependencies, files }: DeclaredUse,
	digests: CurrentDigests,
	others: readonly ReusableSession['state'][] = [],
) {
	const declared = reached.union(dependencies);
	if (files.length > 0) {
		const gone = new Set<string>();
		for (const state of [...sessions.map(({ state }) => state), ...others]) {
			for (const id of Object.keys(state)) if (!digests.has(id)) gone.add(id);
		}

		for (const pattern of files) for (const id of filesAmong(gone, pattern)) declared.add(id);
	}
	return { sessions, reached: declared, broken } satisfies StoredChain<Session>;
}

/**
 * The completed sessions that stand for the current plugins in no order. An edit of a
 * dependency that any session of the chain ever reached rules out every session that ran before the
 * edit. The sessions that happened to skip it would otherwise hide the edit from every later run. A
 * session that this machine cannot use still counts toward what the chain reached.
 *
 * The result depends only on the set of stored sessions. Two stores thus merge by a copy of the
 * entries that one of them lacks.
 */
export function reusableSessions<Session extends ReusableSession>(
	chain: StoredChain<Session>,
	digests: CurrentDigests,
) {
	const reach = reachOf(chain);
	return chain.sessions.filter(
		({ completed, state }) => completed && holds(reach, state, digests),
	);
}

/**
 * Why a chain reuses none of its sessions. The closest session explains it. That is the one with the
 * fewest changed dependencies, the latest on a tie. The last of a series of edits then names only
 * its own files.
 */
export function rerunOf(
	chain: StoredChain,
	digests: CurrentDigests,
	// oxlint-disable-next-line slopstopper/no-inferrable-return-type -- the report owns the closed set of reasons
): Reuse {
	const reach = reachOf(chain);
	const closest = least(
		chain.sessions.map(({ startedAt, state }) => ({
			startedAt,
			changed: changedIn(reach, state, digests),
		})),
		({ changed: { length: a }, startedAt: x }, { changed: { length: b }, startedAt: y }) =>
			a === b ? ascending(y, x) : a - b,
	);
	if (typeof closest === 'undefined') {
		return { type: chain.broken.length > 0 ? 'unreadable' : 'new' };
	}

	const [first, ...rest] = closest.changed.sort(ascending);
	return typeof first === 'undefined'
		? { type: 'errored' }
		: { type: 'changed', dependencies: [first, ...rest] };
}

interface Started {
	readonly id: string;
	readonly startedAt: string;
}

/** Two machines can start a session at the same instant. */
export function compareStarts({ id: a, startedAt: x }: Started, { id: b, startedAt: y }: Started) {
	return x === y ? ascending(a, b) : ascending(x, y);
}

/** Whether `state` stands for the current inputs of a chain without a session of its own there. */
export function stateHolds(
	chain: StoredChain,
	state: ReusableSession['state'],
	digests: CurrentDigests,
) {
	// An unreadable session could have reached anything.
	const ids = chain.broken.length > 0 ? Object.keys(state) : reachOf(chain);
	return holds(ids, state, digests);
}

/**
 * Every dependency that a session of the chain reached. An errored session counts too. An unreadable
 * one could have reached anything. Only sessions of exactly the current state then hold.
 */
export function reachOf({ sessions, reached, broken }: StoredChain) {
	const reach = new Set(reached);
	for (const { observed, state } of sessions) {
		for (const id of Object.keys(broken.length > 0 ? state : observed)) reach.add(id);
	}
	return reach;
}

function holds(ids: Iterable<string>, state: ReusableSession['state'], digests: CurrentDigests) {
	for (const id of ids) if (state[id] !== digests.get(id)) return false;
	return true;
}

function changedIn(
	ids: Iterable<string>,
	state: ReusableSession['state'],
	digests: CurrentDigests,
) {
	const changed: string[] = [];
	for (const id of ids) if (state[id] !== digests.get(id)) changed.push(id);
	return changed;
}

/** A plugin with its name and its digests under its plugin scope for the harness of the invocation. */
interface DigestedPlugin {
	readonly name: string;
	readonly digests: Pick<PluginDigests, 'full' | 'dependencies'>;
}

/** Both Conditions can execute handlers. Only the Plugin Condition observes Plugins. */
export function observationDigests(
	plugins: Iterable<DigestedPlugin>,
	servers: Iterable<{ readonly handlers: ReadonlyMap<string, string> }>,
) {
	const digests = new Map<string, string>();
	for (const { name, digests: own } of plugins) {
		digests.set(wholeOf(name), own.full);
		for (const [id, digest] of own.dependencies) digests.set(id, digest);
	}

	for (const { handlers } of servers) {
		for (const [id, digest] of handlers) digests.set(id, digest);
	}
	return digests;
}

/** The dependencies that a session reached with their digests. */
export function digestObserved(
	{ whole, dependencies }: Pick<Observed, 'whole' | 'dependencies'>,
	digests: ReadonlyMap<string, string>,
	handlers: readonly string[],
) {
	// Sorted so that the same observations store the same record.
	return Object.fromEntries(
		[...whole.values().map(plugin => wholeOf(plugin)), ...dependencies, ...handlers]
			.sort(ascending)
			.values()
			.map(id => [id, digestOf(digests, id)]),
	) satisfies ObservedDigests;
}

/** The ID that stands for a plugin that a session observed whole. */
export function wholeOf(plugin: string) {
	return `${plugin}:*`;
}

function digestOf(digests: ReadonlyMap<string, string>, id: string) {
	const digest = digests.get(id);
	if (typeof digest === 'undefined') {
		throw new TypeError(`The session observed \`${id}\`. It has no current digest.`);
	}
	return digest;
}

/** The union of the observations of one plugin set, such as those of the Sessions of one Attempt. */
export function unionOf(observations: readonly ObservedDigests[]) {
	return Object.fromEntries(
		observations.flatMap(observed => Object.entries(observed)),
	) satisfies ObservedDigests;
}
