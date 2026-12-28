import type { ExcerptId } from '@ascendo/core/harness';
import { CONDITIONS, type Condition } from '@ascendo/reporter';
import type { NonEmptyTuple, Writable } from 'type-fest';

import {
	loadedPlugins,
	locationOf,
	readsOf,
	type Dependencies,
	type ScopedCopy,
} from '#plugins/index.ts';
import {
	observationDigests,
	wholeOf,
	type CurrentDigests,
	type DeclaredUse,
} from '#reuse/index.ts';

import { conversationOf, triggersFor, type Case } from './discover/index.ts';
import { keyAfter, keyRoot } from './keys.ts';
import { settingsOf, type HarnessSettings } from './settings.ts';
import type { Start } from './starts.ts';

/** One message of a conversation with everything that a Session of it depends on. */
export interface PlannedMessage {
	readonly case: Case;
	/** The key of the chain of its Sessions. */
	readonly key: string;
	readonly settings: HarnessSettings['settings'];
	/** The indexes of the messages from the Root Case to this one. */
	readonly path: Readonly<NonEmptyTuple<number>>;
	/** This Invocation evaluates the Case. A message without it only leads to one that does. */
	readonly isSelected: boolean;
	/** Another Case of the Suite can send the next message. */
	readonly isFollowed: boolean;
	/** What `triggers` of the Case declares. A Session counts as if it had used it. */
	readonly declared: DeclaredUse;
}

/** What every Attempt of the Cases with one Root Case shares in one Condition. */
export interface PlannedConversation {
	readonly condition: Condition;
	readonly start: Start;
	/** The current digest of everything that a Session of it can reach. */
	readonly digests: CurrentDigests;
	/** The first one is that of the Root Case. Each other one comes after the message that it follows. */
	readonly messages: Readonly<NonEmptyTuple<PlannedMessage>>;
}

interface PlanInputs {
	readonly run: HarnessSettings;
	/** Every plugin of the source with its scope for the harness. */
	readonly plugins: ReadonlyMap<string, ScopedCopy>;
	/** By the Root Case. */
	readonly starts: ReadonlyMap<Case, Start>;
	/** The Cases of the whole Suite that another Case follows. */
	readonly followed: ReadonlySet<Case>;
}

/** The conversations that the selected Cases need in both Conditions. */
export function planConversations(inputs: PlanInputs, cases: Iterable<Case>) {
	const byRoot = Map.groupBy(cases, evalCase => {
		const [root] = conversationOf(evalCase);
		return root;
	});
	// Few sets of plugins and servers serve many Cases. A plugin can have a thousand digests.
	const reachable = new Map<string, CurrentDigests>();
	const planned: PlannedConversation[] = [];
	for (const condition of CONDITIONS) {
		for (const [root, selected] of byRoot) {
			planned.push(planConversation(inputs, { condition, root, selected, reachable }));
		}
	}
	return planned;
}

interface ConversationPlan {
	readonly condition: Condition;
	readonly root: Case;
	readonly selected: readonly Case[];
	readonly reachable: Map<string, CurrentDigests>;
}

function planConversation(
	{ run, plugins, starts, followed }: PlanInputs,
	{ condition, root, selected, reachable }: ConversationPlan,
): PlannedConversation {
	const start = starts.get(root);
	if (typeof start === 'undefined') {
		throw new TypeError(`The start of case \`${root.id}\` is unknown.`);
	}

	const loaded = loadedPlugins(plugins, condition, root.plugins);
	const servers = root.world.map(({ server }) => server);
	const set = JSON.stringify([loaded.map(({ name }) => name), servers.map(({ id }) => id)]);
	const own = new Set(selected);
	const rootSettings = settingsOf(run, root.overrides);
	const first: PlannedMessage = {
		case: root,
		key: keyRoot(
			{ condition, plugins: loaded, world: root.world, start: start.digest },
			root,
			rootSettings,
		),
		settings: rootSettings.settings,
		path: [0],
		isSelected: own.has(root),
		isFollowed: followed.has(root),
		declared: declaredBy(root),
	};
	const messages: Writable<NonEmptyTuple<PlannedMessage>> = [first];
	const known = new Map([[root, first]]);

	for (const evalCase of selected) visit(evalCase);

	return {
		condition,
		start,
		digests: reachable.getOrInsertComputed(set, () => observationDigests(loaded, servers)),
		messages,
	};

	function visit(evalCase: Case): PlannedMessage {
		const planned = known.get(evalCase);
		if (typeof planned !== 'undefined') return planned;
		if (typeof evalCase.after === 'undefined') {
			throw new TypeError(`Case \`${evalCase.id}\` starts another conversation.`);
		}

		const {
			key: before,
			path: [origin, ...between],
		} = visit(evalCase.after);
		const settings = settingsOf(run, evalCase.overrides);
		const message: PlannedMessage = {
			case: evalCase,
			key: keyAfter(before, evalCase, settings),
			settings: settings.settings,
			path: [origin, ...between, messages.length],
			isSelected: own.has(evalCase),
			isFollowed: followed.has(evalCase),
			declared: declaredBy(evalCase),
		};
		messages.push(message);
		known.set(evalCase, message);
		return message;
	}

	function declaredBy({ triggers }: Case): DeclaredUse {
		// No Session of the Baseline Condition can use a Plugin.
		if (condition === 'baseline') return NOTHING_DECLARED;

		const dependencies = new Set<string>();
		for (const { plugin, excerpts } of triggersFor(run.harness, triggers)) {
			const copy = plugins.get(plugin);
			if (typeof copy === 'undefined') {
				throw new TypeError(`No scope of \`${plugin}\` for \`${run.harness}\`.`);
			}
			for (const id of excerpts) {
				const used = usedBy(id, copy.dependencies);
				if (typeof used === 'undefined') {
					// Its code can read the files of every Plugin of the Session.
					for (const { name } of loaded) dependencies.add(wholeOf(name));
				} else {
					for (const own of used) dependencies.add(own);
				}
			}
		}
		return {
			dependencies,
			// A pattern stays without a match on this Harness. The Plugin can have lost its last file.
			files: triggers.expected
				.values()
				.filter(({ kind }) => kind === 'file')
				.map(({ plugin, name }) => ({ plugin, pattern: name }))
				.toArray(),
		};
	}
}

const NOTHING_DECLARED = { dependencies: new Set<string>(), files: [] } satisfies DeclaredUse;

/** What a Session depends on that used the excerpt. Absent when nothing tells what its code reads. */
function usedBy(id: ExcerptId, dependencies: Dependencies) {
	const loaded = dependencies.byExcerpt.get(id);
	if (typeof loaded === 'undefined') {
		const { path } = locationOf(id);
		return readsOf(path, dependencies);
	}
	if (!loaded.executes) return loaded.dependencies;
}
