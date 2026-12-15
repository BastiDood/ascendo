import type { ExcerptId, Invoked } from '#adapter/harness.ts';
import type { SkillRun, Trigger } from '#contract/grade.ts';
import { compareCodeUnits } from '#order.ts';
import type { ExpectedTrigger } from '#run/discover/index.ts';
import type { SessionPlugin } from '#run/observe/index.ts';

/** Each run of a skill in the order that the session ran them. */
export function skillsOf(invoked: readonly Invoked[]) {
	return invoked.reduce<SkillRun[]>((skills, { kind, plugin, name }) => {
		if (kind === 'skill') {
			skills.push(typeof plugin === 'undefined' ? { name } : { plugin, name });
		}
		return skills;
	}, []);
}

/** The excerpts of the plugins under test that fired, each once, sorted. */
export function triggersOf(invoked: readonly Invoked[]) {
	const fired = invoked.values().reduce((excerpts, { excerpt }) => {
		if (typeof excerpt === 'string') excerpts.add(excerpt);
		return excerpts;
	}, new Set<ExcerptId>());
	return [...fired].sort(compareCodeUnits);
}

/**
 * The triggers of a run of `harness` as the report shows them. Each one appears once. They come in
 * the order of `compareTriggers`. Each expected trigger whose excerpt fired keeps the name that the
 * case writes. Each other excerpt that fired shows by the first name that the plugin scope of
 * `harness` gives it.
 */
export function namedTriggers(
	fired: readonly ExcerptId[],
	expected: readonly ExpectedTrigger[],
	harness: string,
	plugins: ReadonlyMap<string, Pick<SessionPlugin, 'index'>>,
) {
	const named = new Map<string, Trigger>();
	for (const id of fired) {
		const matches = expected.filter(({ excerpts }) => excerpts.get(harness) === id);
		for (const { plugin, kind, name } of matches.length > 0
			? matches
			: [excerptTrigger(id, plugins)]) {
			const trigger = { plugin, kind, name } satisfies Trigger;
			named.set(triggerKey(trigger), trigger);
		}
	}
	return named.values().toArray().sort(compareTriggers);
}

/**
 * An excerpt by its first name in the scope of its plugin. An adapter reports an excerpt only for a
 * name of the scope. The chain key covers the scope digest. A reused session thus fired only
 * excerpts that the current scope names.
 */
function excerptTrigger(id: ExcerptId, plugins: ReadonlyMap<string, Pick<SessionPlugin, 'index'>>) {
	const plugin = id.slice(0, id.indexOf(':'));
	const copy = plugins.get(plugin);
	const activation = copy?.index.activations.get(id);
	const name = activation?.names[0];
	if (typeof activation === 'undefined' || typeof name === 'undefined') {
		throw new TypeError(`No plugin scope names the excerpt ${id}.`);
	}
	return { plugin, kind: activation.kind, name } satisfies Trigger;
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
