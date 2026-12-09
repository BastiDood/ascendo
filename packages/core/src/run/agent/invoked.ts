import type { AgentPlugin, Invoked, UnitId } from '#adapter/harness.ts';
import type { SkillRun, Trigger } from '#contract/grade.ts';
import { compareCodeUnits } from '#order.ts';
import type { ExpectedTrigger } from '#run/discover/index.ts';

/** Each run of a skill in the order that the session ran them. */
export function skillsOf(invoked: readonly Invoked[]) {
	return invoked.reduce<SkillRun[]>((skills, { kind, plugin, name }) => {
		if (kind === 'skill') {
			skills.push(typeof plugin === 'undefined' ? { name } : { plugin, name });
		}
		return skills;
	}, []);
}

/** The units of the plugins under test that fired, each once, sorted. */
export function triggersOf(invoked: readonly Invoked[]) {
	const fired = invoked.values().reduce((units, { unit }) => {
		if (typeof unit === 'string') units.add(unit);
		return units;
	}, new Set<UnitId>());
	return [...fired].sort(compareCodeUnits);
}

/**
 * The triggers of a run of `harness` as the report shows them. Each one appears once. They come in
 * the order of their names. Each expected trigger whose unit fired keeps the name that the case
 * writes. Each other unit that fired shows by the first name that the plugin scope of `harness`
 * gives it.
 */
export function namedTriggers(
	fired: readonly UnitId[],
	expected: readonly ExpectedTrigger[],
	harness: string,
	plugins: ReadonlyMap<string, Pick<AgentPlugin, 'scope'>>,
) {
	const named = new Map<string, Trigger>();
	for (const unit of fired) {
		const matches = expected.filter(({ units }) => units.get(harness) === unit);
		for (const trigger of matches.length > 0 ? matches : [unitTrigger(unit, plugins)]) {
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

/**
 * A unit by its first name in the scope of its plugin. An adapter reports a unit only for a name of
 * the scope. The chain key covers the scope digest. A reused session thus fired only units that the
 * current scope names.
 */
function unitTrigger(unit: UnitId, plugins: ReadonlyMap<string, Pick<AgentPlugin, 'scope'>>) {
	for (const [plugin, { scope }] of plugins) {
		const scoped = scope.units.find(({ anchor }) => `${plugin}:${anchor}` === unit);
		const name = scoped?.names[0];
		if (typeof name !== 'undefined') return { plugin, name } satisfies Trigger;
	}
	throw new TypeError(`No plugin scope names the unit ${unit}.`);
}

/** `<plugin>:<name>`. This is how `triggers` in `+prompt.md` writes a trigger. */
export function triggerName({ plugin, name }: Trigger) {
	return `${plugin}:${name}`;
}
