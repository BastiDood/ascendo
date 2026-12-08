import type { Invoked, UnitId } from '#adapter/harness.ts';
import type { SkillRun, Trigger } from '#contract/grade.ts';
import { compareCodeUnits } from '#order.ts';
import type { ExpectedTrigger } from '#run/discover/index.ts';

/** Each run of a skill in the order that the session ran them. */
export function skillsOf(invoked: readonly Invoked[]) {
	return invoked.flatMap(({ kind, plugin, name }) =>
		kind === 'skill'
			? [typeof plugin === 'undefined' ? { name } : ({ plugin, name } satisfies SkillRun)]
			: [],
	);
}

/** The units of the plugins under test that fired, each once, sorted. */
export function triggersOf(invoked: readonly Invoked[]) {
	const fired = new Set(
		invoked.values().flatMap(({ unit }) => (typeof unit === 'undefined' ? [] : [unit])),
	);
	return [...fired].sort(compareCodeUnits);
}

/**
 * The triggers of a run of `harness` as the report shows them. Each one appears once. They come in
 * the order of their names. Each expected trigger whose unit fired keeps the name that the case
 * writes. Each other unit that fired shows as `<plugin>:<anchor>`.
 */
export function namedTriggers(
	fired: readonly UnitId[],
	expected: readonly ExpectedTrigger[],
	harness: string,
) {
	const named = new Map<string, Trigger>();
	for (const unit of fired) {
		const matches = expected.filter(({ units }) => units.get(harness) === unit);
		for (const trigger of matches.length > 0 ? matches : [anchorTrigger(unit)]) {
			const { plugin, name } = trigger;
			named.set(triggerName(trigger), { plugin, name });
		}
	}

	return named
		.entries()
		.toArray()
		.sort(([a], [b]) => compareCodeUnits(a, b))
		.map(([, trigger]) => trigger);
}

/** A unit as `<plugin>:<anchor>`. The adapters name a plugin by the text before the first `:`. */
function anchorTrigger(unit: UnitId) {
	const colon = unit.indexOf(':');
	return { plugin: unit.slice(0, colon), name: unit.slice(colon + 1) } satisfies Trigger;
}

/** `<plugin>:<name>`. This is how `triggers` in `+prompt.md` writes a trigger. */
export function triggerName({ plugin, name }: Trigger) {
	return `${plugin}:${name}`;
}
