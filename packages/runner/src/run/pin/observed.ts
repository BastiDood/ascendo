import { compareCodeUnits } from '@ascendo/adapter/order';

import type { Condition } from '#run/condition.ts';
import type { ObservedDigests } from '#run/generation.ts';
import { surfaceDigests } from '#run/plugin/index.ts';

import type { CaseObservations, PlannedInputs } from './file.ts';

/** The digests of each plugin of the plugin source by name. */
type SourceDigests = PlannedInputs['plugins'];

/** A plugin of a set that the plugin source has. Its digests serve as its scope too. */
interface PresentPlugin {
	readonly name: string;
	readonly scope: SourceDigests[string];
	readonly digests: SourceDigests[string];
}

/** A finished run of a case with what it observed. */
interface ObservingRun {
	readonly case: string;
	readonly condition: Condition;
	readonly observed: ObservedDigests;
}

/** The union of the observations of one plugin set, such as those of a session and the turns that it continues. */
export function unionOf(observations: readonly ObservedDigests[]) {
	return {
		whole: [...new Set(observations.flatMap(({ whole }) => whole))].sort(compareCodeUnits),
		excerpts: Object.fromEntries(
			observations
				.flatMap(({ excerpts }) => Object.entries(excerpts))
				.sort(([a], [b]) => compareCodeUnits(a, b)),
		),
	} satisfies ObservedDigests;
}

/**
 * What the runs of each case observed in each condition. Every plugin of the set of the condition
 * counts with its digests in the set, even when no run observed an excerpt of it.
 */
export function observationsOf(
	{ definitions, plugins: digests }: Pick<PlannedInputs, 'definitions' | 'plugins'>,
	runs: Iterable<ObservingRun>,
) {
	// The Baseline Condition loads no Plugin. The Case definition already covers every handler.
	const unions = new Map<string, Map<string, string>>();
	for (const { case: id, condition, observed } of runs) {
		if (condition === 'baseline') continue;

		const union = unions.getOrInsertComputed(id, () => new Map<string, string>());
		for (const [excerpt, digest] of Object.entries(observed.excerpts)) {
			union.set(excerpt, digest);
		}
	}

	return Object.fromEntries(
		Object.entries(definitions).map(([id, { plugins }]) => [
			id,
			{
				baseline: {},
				plugin: observationOf(plugins, digests, unions.get(id)),
			} satisfies CaseObservations,
		]),
	);
}

function observationOf(
	set: readonly string[],
	digests: SourceDigests,
	union?: ReadonlyMap<string, string>,
) {
	const chain = chainOf(set, digests);
	return Object.fromEntries(
		set.map(name => {
			const link = chain.get(name);
			const plugin = digests[name];
			// Discovery checks that the plugin source has every plugin of a set.
			if (typeof link === 'undefined' || typeof plugin === 'undefined') {
				throw new TypeError(`The plugin source has no plugin ${name}.`);
			}

			const whole = `${name}:*`;
			const excerpts =
				typeof union === 'undefined'
					? []
					: union
							.entries()
							.filter(([id]) => id === whole || Object.hasOwn(plugin.excerpts, id))
							.toArray()
							.sort(([a], [b]) => compareCodeUnits(a, b));
			return [name, { ...link, excerpts: Object.fromEntries(excerpts) }];
		}),
	);
}

/**
 * The surface digest and the scope digest of each plugin of a set by name. A plugin that the
 * plugin source does not have is absent. Execution spreads over the plugins that it has.
 */
export function chainOf(set: readonly string[], digests: SourceDigests) {
	const present = set.reduce<PresentPlugin[]>((found, name) => {
		if (!Object.hasOwn(digests, name)) return found;

		const plugin = digests[name];
		if (typeof plugin !== 'undefined') found.push({ name, scope: plugin, digests: plugin });
		return found;
	}, []);
	const links = surfaceDigests(present).toArray();
	return new Map(present.map(({ name }, index) => [name, links[index]]));
}
