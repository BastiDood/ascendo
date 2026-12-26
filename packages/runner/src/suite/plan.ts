import { CONDITIONS, type Condition } from '@ascendo/reporter';
import type { NonEmptyTuple } from 'type-fest';

import { loadedPlugins, type ScopedCopy } from '#plugins/index.ts';
import { observationDigests, type CurrentDigests } from '#reuse/index.ts';

import { conversationOf, type Case } from './discover/index.ts';
import { keyMessages, type PlannedMessage } from './keys.ts';
import type { HarnessSettings } from './settings.ts';
import type { Start } from './starts.ts';

export type { PlannedMessage };

/** What every Attempt of one Case in one Condition shares. */
export interface PlannedConversation {
	readonly case: Case;
	readonly condition: Condition;
	readonly start: Start;
	/** The current digest of everything that a Session of it can reach. */
	readonly digests: CurrentDigests;
	/** From the root Case to `case`. */
	readonly messages: Readonly<NonEmptyTuple<PlannedMessage>>;
}

interface PlanInputs {
	readonly run: HarnessSettings;
	/** Every plugin of the source with its scope for the harness. */
	readonly plugins: ReadonlyMap<string, ScopedCopy>;
	/** By the root Case. */
	readonly starts: ReadonlyMap<Case, Start>;
}

/** The conversations of the cases in both Conditions. The report orders its Runs the same way. */
export function planConversations({ run, plugins, starts }: PlanInputs, cases: readonly Case[]) {
	// Few sets of plugins and servers serve many Cases. A plugin can have a thousand digests.
	const reachable = new Map<string, CurrentDigests>();
	return CONDITIONS.flatMap(condition =>
		cases.map(evalCase => {
			const [root] = conversationOf(evalCase);
			const start = starts.get(root);
			if (typeof start === 'undefined') {
				throw new TypeError(`The start of case \`${root.id}\` is unknown.`);
			}

			const loaded = loadedPlugins(plugins, condition, root.plugins);
			const servers = root.world.map(({ server }) => server);
			const set = JSON.stringify([
				loaded.map(({ name }) => name),
				servers.map(({ id }) => id),
			]);
			return {
				case: evalCase,
				condition,
				start,
				digests: reachable.getOrInsertComputed(set, () =>
					observationDigests(loaded, servers),
				),
				messages: keyMessages({
					case: evalCase,
					condition,
					run,
					plugins: loaded,
					start: start.digest,
				}),
			} satisfies PlannedConversation;
		}),
	);
}
