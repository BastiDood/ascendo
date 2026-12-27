import type { Condition } from '@ascendo/reporter';
import type { NonEmptyTuple, Writable } from 'type-fest';

import { digestValue } from '#digest.ts';
import { surfaceDigests, type SurfaceInputs } from '#plugins/index.ts';

import { conversationOf, type Case } from './discover/index.ts';
import { settingsOf, type HarnessSettings } from './settings.ts';

/**
 * A change of the stored evidence or of the Observation invalidates paid evidence. A Harness that
 * learns to normalize more does not. Older sessions then lack what it learned.
 */
const CAPTURE_VERSION = 5;
const OBSERVATION_VERSION = 2;

/** One message of a conversation with everything that a Session of it depends on. */
export interface PlannedMessage {
	readonly case: Case;
	/** The key of the chain of its Sessions. */
	readonly key: string;
	readonly settings: HarnessSettings['settings'];
}

interface KeyInputs {
	readonly case: Case;
	readonly condition: Condition;
	readonly run: HarnessSettings;
	/** Those that the sessions load in set order. */
	readonly plugins: readonly { readonly digests: SurfaceInputs }[];
	/** The digest of the start of the conversation. */
	readonly start: string;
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
export function keyMessages({ case: evalCase, condition, run, plugins, start }: KeyInputs) {
	const [first, ...others] = conversationOf(evalCase);
	const settings = settingsOf(run, first.overrides);
	let key = digestValue({
		capture: CAPTURE_VERSION,
		observation: OBSERVATION_VERSION,
		condition,
		plugins: surfaceDigests(plugins.map(({ digests }) => digests))
			.map(({ link }) => link)
			.toArray(),
		servers: serverDigests(first.world, 'digest'),
		start,
		// Two Cases never share a Session. One bad reply could otherwise fail both of them.
		case: evalCase.id,
		run: settings,
		prompt: first.prompt,
	});
	const messages: Writable<NonEmptyTuple<PlannedMessage>> = [
		{ case: first, key, settings: settings.settings },
	];
	for (const message of others) {
		const settings = settingsOf(run, message.overrides);
		key = digestValue({ before: key, run: settings, prompt: message.prompt });
		messages.push({ case: message, key, settings: settings.settings });
	}
	return messages;
}

/** The ID and the digest of each server of `world` in the order of `world`. */
export function serverDigests(world: Case['world'], field: 'digest' | 'full') {
	return world.map(({ server }) => [server.id, server[field]] as const);
}
