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
 * the order of `compareTriggers`. Each expected trigger whose unit fired keeps the name that the case
 * writes. Each other unit that fired shows by the first name that the plugin scope of `harness` gives
 * it.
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
		for (const { plugin, kind, name } of matches.length > 0
			? matches
			: [unitTrigger(unit, plugins)]) {
			const trigger = { plugin, kind, name } satisfies Trigger;
			named.set(triggerKey(trigger), trigger);
		}
	}
	return named.values().toArray().sort(compareTriggers);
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
		if (typeof scoped === 'undefined' || typeof name === 'undefined') continue;
		if (scoped.kind !== 'doc') return { plugin, kind: scoped.kind, name } satisfies Trigger;
	}
	throw new TypeError(`No plugin scope names the unit ${unit}.`);
}

/** The order of triggers by plugin, kind, and name. */
export function compareTriggers(
	{ plugin: aPlugin, kind: aKind, name: aName }: Trigger,
	{ plugin: bPlugin, kind: bKind, name: bName }: Trigger,
) {
	const byPlugin = compareCodeUnits(aPlugin, bPlugin);
	if (byPlugin !== 0) return byPlugin;
	const byKind = compareCodeUnits(aKind, bKind);
	return byKind === 0 ? compareCodeUnits(aName, bName) : byKind;
}

/** One key for each trigger. Only a map or a set reads it. */
export function triggerKey({ plugin, kind, name }: Trigger) {
	return JSON.stringify([plugin, kind, name]);
}

/** How a report labels a trigger: `Skill(<plugin>:<name>)` or `Agent(<plugin>:<name>)`. */
export function triggerName({ plugin, kind, name }: Trigger) {
	return `${kind === 'skill' ? 'Skill' : 'Agent'}(${plugin}:${name})`;
}
