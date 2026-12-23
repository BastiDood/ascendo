import { type Trigger, AscendoError } from '@ascendo/core';
import type { ExcerptId, PluginScope } from '@ascendo/core/harness';

/** A skill or an agent by its plugin and its name within the plugin. */
export interface NamedTrigger {
	readonly plugin: string;
	readonly name: string;
}

/** The skills and the agents that `triggers` of a case lists. */
export interface CaseTriggers {
	readonly skills: readonly NamedTrigger[];
	readonly agents: readonly NamedTrigger[];
}

/** A trigger as the case writes it and the excerpt that it names for each harness that runs the case. */
export interface ExpectedTrigger extends Trigger {
	/** The excerpt that the trigger names by harness ID. */
	readonly excerpts: ReadonlyMap<string, ExcerptId>;
}

/** The scope of each plugin by its name and then by harness ID. */
export type PluginScopes = ReadonlyMap<string, ReadonlyMap<string, Pick<PluginScope, 'excerpts'>>>;

/** The harnesses that run a case. */
interface CaseHarnesses {
	readonly scopes: PluginScopes;
	readonly harnesses: Iterable<string>;
}

export interface TriggerReference {
	readonly case: string;
	readonly trigger: Trigger;
}

/** A trigger names a plugin that the case does not load. Such a trigger could never fire. */
export class UnloadedTriggerError extends AscendoError implements TriggerReference {
	override readonly name = 'UnloadedTriggerError';
	readonly case: string;
	readonly trigger: Trigger;

	constructor({ case: evalCase, trigger }: TriggerReference) {
		const { plugin, kind, name } = trigger;
		super(
			`Case \`${evalCase}\` expects the ${kind} \`${name}\` of the plugin \`${plugin}\`. The case does not load the plugin.`,
		);
		this.case = evalCase;
		this.trigger = trigger;
	}
}

export interface UnknownTrigger extends TriggerReference {
	readonly harness: string;
}

/** A trigger names no skill or agent that the harness loads from its plugin. */
export class UnknownTriggerError extends AscendoError implements UnknownTrigger {
	override readonly name = 'UnknownTriggerError';
	readonly case: string;
	readonly trigger: Trigger;
	readonly harness: string;

	constructor({ case: evalCase, trigger, harness }: UnknownTrigger) {
		const { plugin, kind, name } = trigger;
		super(
			`Case \`${evalCase}\` expects the ${kind} \`${name}\` of the plugin \`${plugin}\`. The plugin has no ${kind} of that name for the harness \`${harness}\`.`,
		);
		this.case = evalCase;
		this.trigger = trigger;
		this.harness = harness;
	}
}

/**
 * Resolves each trigger of a case through the names of the excerpts of its kind in the plugin scopes of
 * every harness that runs the case. A trigger resolves only within the `plugins` that the case loads.
 */
export function resolveTriggers(
	evalCase: string,
	{ skills, agents }: CaseTriggers,
	plugins: readonly string[],
	{ scopes, harnesses }: CaseHarnesses,
) {
	const loaded = new Set(plugins);
	const triggers = [
		...skills.map(({ plugin, name }) => ({ plugin, kind: 'skill', name }) satisfies Trigger),
		...agents.map(({ plugin, name }) => ({ plugin, kind: 'agent', name }) satisfies Trigger),
	];
	return triggers.map(trigger => {
		const { plugin, kind, name } = trigger;
		if (!loaded.has(plugin)) throw new UnloadedTriggerError({ case: evalCase, trigger });

		const excerpts = Iterator.from(harnesses).map(harness => {
			const excerpt = scopes
				.get(plugin)
				?.get(harness)
				?.excerpts.find(
					({ activation }) =>
						activation?.kind === kind && activation.names.includes(name),
				);
			if (typeof excerpt === 'undefined') {
				throw new UnknownTriggerError({ case: evalCase, trigger, harness });
			}

			const { part, path } = excerpt;
			return [harness, `${plugin}:${part}:${path}` satisfies ExcerptId] as const;
		});
		return { plugin, kind, name, excerpts: new Map(excerpts) } satisfies ExpectedTrigger;
	});
}
