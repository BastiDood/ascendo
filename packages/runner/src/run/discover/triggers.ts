import { type Trigger, type TriggerKind, AscendoError } from '@ascendo/core';
import type { ExcerptId, PluginScope } from '@ascendo/core/harness';

/** A skill or an agent by its plugin and its name within the plugin. */
export interface NamedTrigger {
	readonly plugin: string;
	readonly name: string;
}

/** The skills and the agents that `triggers` of a prompt lists. An absent list leaves its kind unchecked. */
export interface PromptTriggers {
	readonly skills?: readonly NamedTrigger[];
	readonly agents?: readonly NamedTrigger[];
}

/** A trigger as the prompt writes it and the excerpt that it names for each harness that runs the prompt. */
export interface ExpectedTrigger extends Trigger {
	/** The excerpt that the trigger names by harness ID. */
	readonly excerpts: ReadonlyMap<string, ExcerptId>;
}

/** What a prompt expects of the kinds that it declares. */
export interface DeclaredTriggers {
	readonly checked: readonly TriggerKind[];
	readonly expected: readonly ExpectedTrigger[];
}

/** The scope of each plugin by its name and then by harness ID. */
export type PluginScopes = ReadonlyMap<string, ReadonlyMap<string, Pick<PluginScope, 'excerpts'>>>;

/** The harnesses that run a prompt. */
interface PromptHarnesses {
	readonly scopes: PluginScopes;
	readonly harnesses: Iterable<string>;
}

export interface TriggerReference {
	/** The Case or the Turn, such as ``Case `refund` ``. */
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
			`${owner} expects the ${kind} \`${name}\` of the plugin \`${plugin}\`. It does not load the plugin.`,
		);
		this.owner = owner;
		this.trigger = trigger;
	}
}

export interface UnknownTrigger extends TriggerReference {
	readonly harness: string;
}

/** A trigger names no skill or agent that the harness loads from its plugin. */
export class UnknownTriggerError extends AscendoError implements UnknownTrigger {
	override readonly name = 'UnknownTriggerError';
	readonly owner: string;
	readonly trigger: Trigger;
	readonly harness: string;

	constructor({ owner, trigger, harness }: UnknownTrigger) {
		const { plugin, kind, name } = trigger;
		super(
			`${owner} expects the ${kind} \`${name}\` of the plugin \`${plugin}\`. The plugin has no ${kind} of that name for the harness \`${harness}\`.`,
		);
		this.owner = owner;
		this.trigger = trigger;
		this.harness = harness;
	}
}

/**
 * Resolves each trigger of a prompt through the names of the excerpts of its kind in the plugin scopes of
 * every harness that runs it. A trigger resolves only within the `plugins` that the prompt loads.
 */
export function resolveTriggers(
	owner: string,
	{ skills, agents }: PromptTriggers,
	{ scopes, harnesses }: PromptHarnesses,
	plugins: Iterable<string>,
) {
	const loaded = new Set(plugins);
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

	const expected = triggers.map(trigger => {
		const { plugin, kind, name } = trigger;
		if (!loaded.has(plugin)) throw new UnloadedTriggerError({ owner, trigger });

		const excerpts = Iterator.from(harnesses).map(harness => {
			const excerpt = scopes
				.get(plugin)
				?.get(harness)
				?.excerpts.find(
					({ activation }) =>
						activation?.kind === kind && activation.names.includes(name),
				);
			if (typeof excerpt === 'undefined') {
				throw new UnknownTriggerError({ owner, trigger, harness });
			}

			const { part, path } = excerpt;
			return [harness, `${plugin}:${part}:${path}` satisfies ExcerptId] as const;
		});
		return { plugin, kind, name, excerpts: new Map(excerpts) } satisfies ExpectedTrigger;
	});
	return { checked, expected } satisfies DeclaredTriggers;
}
