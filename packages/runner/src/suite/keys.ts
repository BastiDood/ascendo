import type { Condition } from '@ascendo/reporter';

import { digestValue } from '#digest.ts';
import { surfaceDigests, type SurfaceInputs } from '#plugins/index.ts';

import type { Case } from './discover/index.ts';
import type { HarnessSettings } from './settings.ts';

/**
 * A change of the stored evidence or of the Observation invalidates paid evidence. A Harness that
 * learns to normalize more does not. Older sessions then lack what it learned.
 */
const CAPTURE_VERSION = 5;
const OBSERVATION_VERSION = 3;

/** What every message of a conversation shares. Only the first key covers it. */
export interface ConversationInputs {
	readonly condition: Condition;
	/** Those that the sessions load in set order. */
	readonly plugins: readonly { readonly digests: SurfaceInputs }[];
	readonly world: Case['world'];
	/** The digest of the start of the conversation. */
	readonly start: string;
}

type KeyedCase = Pick<Case, 'id' | 'role' | 'prompt'>;

/**
 * The key of the chain of a Root Case. It covers everything that changes what a session does besides
 * the dependencies of the plugins and the tool handlers. The reuse rule checks those by what the
 * sessions of the chain reached. Each plugin counts with its surface digest in the set and its scope
 * digest so that no observation of another shape of the scope is reused. Each server of the world
 * counts with its digest. An edit of a server outside the world thus reuses the chain.
 */
export function keyRoot(
	{ condition, plugins, world, start }: ConversationInputs,
	root: KeyedCase,
	run: HarnessSettings,
) {
	return digestValue({
		capture: CAPTURE_VERSION,
		observation: OBSERVATION_VERSION,
		condition,
		plugins: surfaceDigests(plugins.map(({ digests }) => digests))
			.map(({ link }) => link)
			.toArray(),
		servers: serverDigests(world, 'digest'),
		start,
		message: messageOf(root),
		run,
	});
}

/**
 * The key of a later message covers the one before it. An edit of a message thus changes its own key
 * and those of the messages after it.
 */
export function keyAfter(before: string, evalCase: KeyedCase, run: HarnessSettings) {
	return digestValue({ before, message: messageOf(evalCase), run });
}

/**
 * Two Cases never share the reply to their own messages. Each one is a question of its own. The runs
 * that made the author change the Role of a Case cannot also confirm the new one.
 */
function messageOf({ id, role, prompt }: KeyedCase) {
	return { case: id, role, prompt };
}

/** The ID and the digest of each server of `world` in the order of `world`. */
export function serverDigests(world: Case['world'], field: 'digest' | 'full') {
	return world.map(({ server }) => [server.id, server[field]] as const);
}
