import type { PluginScope, UnitId } from '#adapter/harness.ts';
import type { Trigger } from '#contract/grade.ts';
import { AscendoError } from '#errors.ts';

/** A trigger as the case writes it, with the unit that it names for each harness that runs the case. */
export interface ExpectedTrigger extends Trigger {
	/** The unit that the trigger names, by harness ID. */
	readonly units: ReadonlyMap<string, UnitId>;
}

/** The scope of each plugin for one harness, by plugin name. */
export type HarnessScopes = readonly [harness: string, scopes: ReadonlyMap<string, PluginScope>];

export interface TriggerReference {
	readonly case: string;
	/** The trigger as `<plugin>:<name>`. */
	readonly trigger: string;
}

/** A trigger names a plugin that the case does not load. Such a trigger could never fire. */
export class UnloadedTriggerError extends AscendoError implements TriggerReference {
	override readonly name = 'UnloadedTriggerError';
	readonly case: string;
	readonly trigger: string;

	constructor({ case: evalCase, trigger }: TriggerReference) {
		super(
			`Case ${evalCase} expects the trigger ${trigger}. The case does not load its plugin.`,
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
	readonly trigger: string;
	readonly harness: string;

	constructor({ case: evalCase, trigger, harness }: UnknownTrigger) {
		super(
			`Case ${evalCase} expects the trigger ${trigger}. It names no unit of its plugin for the harness \`${harness}\`.`,
		);
		this.case = evalCase;
		this.trigger = trigger;
		this.harness = harness;
	}
}

/**
 * Resolves each trigger of a case through the names of the plugin scopes of every harness that runs
 * the case. A trigger resolves only within the `plugins` that the case loads.
 */
export function resolveTriggers(
	evalCase: string,
	triggers: readonly Trigger[],
	plugins: readonly string[],
	harnesses: readonly HarnessScopes[],
) {
	const loaded = new Set(plugins);
	return triggers.map(({ plugin, name }) => {
		const reference = { case: evalCase, trigger: `${plugin}:${name}` };
		if (!loaded.has(plugin)) throw new UnloadedTriggerError(reference);

		const units = harnesses.map(([harness, scopes]) => {
			const unit = scopes
				.get(plugin)
				?.units.find(({ names }) => names.includes(reference.trigger));
			if (typeof unit === 'undefined') {
				throw new UnknownTriggerError({ ...reference, harness });
			}
			return [harness, `${plugin}:${unit.anchor}` satisfies UnitId] as const;
		});
		return { plugin, name, units: new Map(units) } satisfies ExpectedTrigger;
	});
}
