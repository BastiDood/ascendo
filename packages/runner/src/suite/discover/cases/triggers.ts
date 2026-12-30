import { type Trigger, type TriggerKind, AscendoError } from '@ascendo/core';
import type { Excerpt, ExcerptId, PluginScope } from '@ascendo/core/harness';

import { filesOf, matchesOf } from '#plugins/index.ts';

/** A skill or an agent by its plugin and its name within the plugin. */
export interface NamedTrigger {
	readonly plugin: string;
	readonly name: string;
}

/** On-demand files of a plugin that no name invokes. */
export interface FileTrigger {
	readonly plugin: string;
	/** A pattern in the syntax of `.gitignore`. It is relative to the root of the plugin. */
	readonly path: string;
}

/** What `triggers` of a prompt lists. An absent list leaves its kind unchecked. */
export interface PromptTriggers {
	readonly skills?: readonly NamedTrigger[];
	readonly agents?: readonly NamedTrigger[];
	readonly files?: readonly FileTrigger[];
}

/** A trigger as the prompt writes it and the excerpts that it names for each harness that can fire it. */
export interface ExpectedTrigger extends Trigger {
	/**
	 * The excerpts by the ID of the harness. The trigger fires with any of them. Only a pattern can
	 * match several. A harness that finds none is absent. Codex has no agents of a plugin.
	 */
	readonly excerpts: NamedExcerpts;
}

type NamedExcerpts = ReadonlyMap<string, ReadonlySet<ExcerptId>>;

/** An expected trigger with the excerpts that it names for one harness. */
export interface HarnessTrigger extends Trigger {
	readonly excerpts: ReadonlySet<ExcerptId>;
}

/** What a prompt expects of the kinds that it declares. */
export interface DeclaredTriggers {
	readonly checked: readonly TriggerKind[];
	readonly expected: readonly ExpectedTrigger[];
}

/** The expected triggers that `harness` can fire. */
export function* triggersFor(harness: string, { expected }: Pick<DeclaredTriggers, 'expected'>) {
	for (const { plugin, kind, name, excerpts } of expected) {
		const own = excerpts.get(harness);
		if (typeof own !== 'undefined') {
			yield { plugin, kind, name, excerpts: own } satisfies HarnessTrigger;
		}
	}
}

/** The scope of each plugin by its name and then by harness ID. */
export type PluginScopes = ReadonlyMap<string, ReadonlyMap<string, Pick<PluginScope, 'excerpts'>>>;

type Names = Iterable<string>;

/** The prompt whose triggers resolve. */
interface TriggerOwner {
	/** The Case, such as ``Case `refund` ``. */
	readonly owner: string;
	/** The plugins that the prompt loads. */
	readonly plugins: Names;
}

export interface TriggerReference {
	/** The Case, such as ``Case `refund` ``. */
	readonly owner: string;
	readonly trigger: Trigger;
}

/** A trigger names a plugin that its owner does not load. Such a trigger could never fire. */
export class UnloadedTriggerError extends AscendoError implements TriggerReference {
	override readonly name = 'UnloadedTriggerError';
	readonly owner: string;
	readonly trigger: Trigger;

	constructor({ owner, trigger }: TriggerReference) {
		const { plugin, kind, name } = trigger;
		super(
			`${owner} expects the ${kind} trigger \`${name}\` but does not load plugin \`${plugin}\`.`,
		);
		this.owner = owner;
		this.trigger = trigger;
	}
}

/** A trigger names no skill, agent, or on-demand file that any harness finds in its plugin. */
export class UnknownTriggerError extends AscendoError implements TriggerReference {
	override readonly name = 'UnknownTriggerError';
	readonly owner: string;
	readonly trigger: Trigger;

	constructor({ owner, trigger }: TriggerReference) {
		const { plugin, kind, name } = trigger;
		super(
			`${owner} expects the ${kind} trigger \`${name}\` in plugin \`${plugin}\`. ${absenceOf(kind)}.`,
		);
		this.owner = owner;
		this.trigger = trigger;
	}
}

function absenceOf(kind: TriggerKind) {
	switch (kind) {
		case 'skill':
			return 'None of the configured harnesses found a skill with that name';
		case 'agent':
			return 'None of the configured harnesses found an agent with that name';
		case 'file':
			return 'The pattern did not match any eligible files. File triggers only apply to files loaded on demand by path';
	}
}

/**
 * Resolves the triggers of prompts. A name resolves through the names of the excerpts of its kind and a
 * pattern through the paths of the excerpts without a name.
 */
export class TriggerResolver {
	readonly #scopes: PluginScopes;
	/** Many prompts share a trigger. Its key leaves out the prompt. */
	readonly #excerpts = new Map<string, NamedExcerpts>();

	constructor(scopes: PluginScopes) {
		this.#scopes = scopes;
	}

	/**
	 * A trigger must name something for at least one harness of the suite. The harnesses differ in what
	 * they find in a plugin. The others leave the trigger out.
	 */
	resolve({ owner, plugins }: TriggerOwner, prompt: PromptTriggers) {
		const loaded = new Set(plugins);
		const { checked, triggers } = triggersOf(prompt);
		const expected = triggers.map(trigger => {
			const { plugin, kind, name } = trigger;
			if (!loaded.has(plugin)) throw new UnloadedTriggerError({ owner, trigger });

			const excerpts = this.#excerptsOf(trigger);
			if (excerpts.size === 0) throw new UnknownTriggerError({ owner, trigger });

			return { plugin, kind, name, excerpts } satisfies ExpectedTrigger;
		});
		return { checked, expected } satisfies DeclaredTriggers;
	}

	#excerptsOf(trigger: Trigger) {
		const { plugin, kind, name } = trigger;
		return this.#excerpts.getOrInsertComputed(JSON.stringify([plugin, kind, name]), () => {
			const scopes = this.#scopes.get(plugin);
			if (typeof scopes === 'undefined') throw new TypeError(`No scope of \`${plugin}\`.`);
			return new Map(
				scopes
					.entries()
					.map(
						([harness, { excerpts }]) =>
							[harness, new Set(excerptsOf(trigger, excerpts))] as const,
					)
					.filter(([, named]) => named.size > 0),
			);
		});
	}
}

/** The kinds that a prompt declares and its triggers in the order of the prompt. */
function triggersOf({ skills, agents, files }: PromptTriggers) {
	const checked: TriggerKind[] = [];
	const triggers: Trigger[] = [];
	for (const [kind, names] of [
		['skill', skills],
		['agent', agents],
	] as const) {
		if (typeof names === 'undefined') continue;
		checked.push(kind);
		for (const { plugin, name } of names) triggers.push({ plugin, kind, name });
	}

	if (typeof files !== 'undefined') {
		checked.push('file');
		for (const { plugin, path } of files) triggers.push({ plugin, kind: 'file', name: path });
	}
	return { checked, triggers };
}

/** The IDs of the excerpts among those of its plugin that a trigger names. */
function* excerptsOf({ plugin, kind, name }: Trigger, listed: readonly Excerpt[]) {
	switch (kind) {
		case 'skill':
		case 'agent':
			for (const { part, path, activation } of listed) {
				if (activation?.kind !== kind || !activation.names.includes(name)) continue;
				yield `${plugin}:${part}:${path}` satisfies ExcerptId;
			}
			return;
		case 'file': {
			const files = filesOf(plugin, listed);
			const matched = new Set(matchesOf(name, files.keys()));
			for (const [path, id] of files) if (matched.has(path)) yield id;
		}
	}
}
