import type { NonEmptyTuple, Writable } from 'type-fest';

import { digestValue, type SourceDigest } from './digest/index.ts';
import type { Case, ServerStart } from './discover/index.ts';
import type { Invocation } from './invocation.ts';
import type { PlannedConversation } from './plan/index.ts';
import { loadedPlugins, surfaceDigests, type SurfaceInputs } from './plugin/index.ts';
import type { ResumeData } from './resume.ts';
import type { DigestedServer } from './servers/index.ts';
import { startOf, type StartCopy, type StartOrigin } from './starts.ts';
import type { StoredEntry, StoredEvidence } from './store.ts';

/** The World and the copied Workspace of the root Case. */
export interface WorldStart extends StartCopy {
	readonly world: readonly ServerStart<DigestedServer>[];
}

/** Where a message of an Attempt begins: the root Case and what each earlier message changed. */
export class Start {
	readonly root: WorldStart;
	/** The Evidence of every earlier message. Absent when another machine has a part of it. */
	readonly earlier: readonly StoredEvidence[] | undefined;

	constructor(root: WorldStart, earlier: readonly StoredEvidence[] | undefined) {
		this.root = root;
		this.earlier = earlier;
	}

	/** The root Case supplies the faults to every message. */
	get world() {
		return this.root.world;
	}

	/** Where the message after `entry` begins. */
	after(entry: Pick<StoredEntry, 'evidence'>) {
		return new Start(this.root, withEvidence(this.earlier, entry));
	}
}

/** Only complete Evidence can rebuild a Workspace. */
export function withEvidence(
	earlier: readonly StoredEvidence[] | undefined,
	{ evidence }: Pick<StoredEntry, 'evidence'>,
) {
	if (typeof earlier === 'undefined' || typeof evidence === 'undefined') return;
	return [...earlier, evidence];
}

/** The first message of a new Attempt. */
export interface FirstMessage {
	readonly kind: 'first';
	readonly start: Start;
}

/** A message that continues a Session of this machine. */
export interface NextMessage {
	readonly kind: 'next';
	readonly start: Start;
	/** The Session that answered the message before. */
	readonly entry: StoredEntry;
	readonly resume: ResumeData;
	/** This Invocation ran that Session. */
	readonly own: boolean;
}

export type OpenMessage = FirstMessage | NextMessage;

/**
 * A change of the stored evidence or of the Observation invalidates paid evidence. A Harness that
 * learns to normalize more does not. Older sessions then lack what it learned.
 */
const CAPTURE_VERSION = 5;
const OBSERVATION_VERSION = 1;

/** One message of a conversation with the key of the chain of its Sessions. */
export interface KeyedMessage {
	readonly case: Case;
	readonly key: string;
}

interface KeyInputs extends Pick<Invocation, 'agentSettings'> {
	readonly plugins: ReadonlyMap<string, { readonly digests: SurfaceInputs }>;
	readonly starts: ReadonlyMap<StartOrigin, SourceDigest>;
}

/**
 * The messages that a Run of the case sends with the key of each chain. A key covers everything that
 * changes what a session does besides the on-demand excerpts and the tool handlers. The reuse rule
 * checks those by what the sessions of the chain reached. Each plugin counts with its surface digest
 * in the set and its scope digest so that no observation of another shape of the scope is reused.
 * Each server of the world counts with its digest. An edit of a server outside the world thus reuses
 * the chain.
 *
 * Every message has the plugins and the world of the root Case. The first key covers them. Each later
 * key covers the one before it. An edit of a message thus changes its own key and those of the
 * messages after it.
 */
export function keyMessages(
	{ agentSettings, plugins, starts }: KeyInputs,
	{
		case: { id },
		condition,
		messages: [first, ...others],
	}: Pick<PlannedConversation, 'case' | 'condition' | 'messages'>,
) {
	const { digest: start } = startOf(starts, first);
	let key = digestValue({
		capture: CAPTURE_VERSION,
		observation: OBSERVATION_VERSION,
		condition,
		plugins: surfaceDigests(
			loadedPlugins(plugins, condition, first.plugins).map(({ digests }) => digests),
		)
			.map(({ link }) => link)
			.toArray(),
		servers: serverDigests(first.world, 'digest'),
		start,
		// Two Cases never share a Session. One bad reply could otherwise fail both of them.
		case: id,
		...inputOf(first),
	});
	const keyed: Writable<NonEmptyTuple<KeyedMessage>> = [{ case: first, key }];
	for (const message of others) {
		key = digestValue({ before: key, ...inputOf(message) });
		keyed.push({ case: message, key });
	}
	return keyed;

	function inputOf({ prompt, overrides }: Case) {
		return { run: agentSettings.get(overrides), prompt };
	}
}

/** The ID and the digest of each server of `world` in the order of `world`. */
export function serverDigests(world: Start['world'], field: 'digest' | 'full') {
	return world.map(({ server }) => [server.id, server[field]] as const);
}
