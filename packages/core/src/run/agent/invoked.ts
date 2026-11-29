import type { Invoked } from '#adapter/harness.ts';
import type { SkillRun, Trigger } from '#contract/grade.ts';
import { compareCodeUnits } from '#order.ts';

/** Each run of a skill, in the order that the session ran them. */
export function skillsOf(invoked: readonly Invoked[]) {
	return invoked.flatMap(({ kind, plugin, name }) =>
		kind === 'skill'
			? [typeof plugin === 'undefined' ? { name } : ({ plugin, name } satisfies SkillRun)]
			: [],
	);
}

/** The skills and agents of the loaded `plugins` that fired, each once, in the order of their names. */
export function triggersOf(invoked: readonly Invoked[], plugins: readonly string[]) {
	const loaded = new Set(plugins);
	const fired = new Map<string, Trigger>();
	for (const { plugin, name } of invoked) {
		if (typeof plugin !== 'undefined' && loaded.has(plugin)) {
			const trigger = { plugin, name } satisfies Trigger;
			fired.set(triggerName(trigger), trigger);
		}
	}

	return fired
		.entries()
		.toArray()
		.sort(([a], [b]) => compareCodeUnits(a, b))
		.map(([, trigger]) => trigger);
}

/** `<plugin>:<name>`, as `triggers` in `+prompt.md` writes a trigger. */
export function triggerName({ plugin, name }: Trigger) {
	return `${plugin}:${name}`;
}
