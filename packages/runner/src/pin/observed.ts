import type { Condition } from '@ascendo/reporter';
import { ascending } from 'd3-array';

import { surfaceDigests } from '#plugins/index.ts';
import type { ObservedDigests } from '#reuse/index.ts';

import type { CaseObservations, PlannedInputs } from './file.ts';

/** The digests of each plugin of the plugin source by name. */
type SourceDigests = PlannedInputs['plugins'];
type SourcePlugin = SourceDigests[string];

/** A plugin of a set that the plugin source has. */
interface PresentPlugin extends SourcePlugin {
	readonly name: string;
}

/** A finished run of a case with what it observed. */
interface ObservingRun {
	readonly case: string;
	readonly condition: Condition;
	readonly observed: ObservedDigests;
}

/**
 * What the runs of each case observed in each condition. Every plugin of the set of the condition
 * counts with its digests in the set, even when no run observed a dependency of it.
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
		for (const [dependency, digest] of Object.entries(observed)) {
			union.set(dependency, digest);
		}
	}

	return Object.fromEntries(
		Object.entries(definitions).map(([id, { plugins }]) => [
			id,
			{
				baseline: {},
				plugin: observationOf(digests, unions.get(id), plugins),
			} satisfies CaseObservations,
		]),
	);
}

function observationOf(
	digests: SourceDigests,
	union: ReadonlyMap<string, string> | undefined,
	set: readonly string[],
) {
	return Object.fromEntries(
		chainOf(digests, set).map(({ plugin, link }) => {
			const { name } = plugin;
			const whole = `${name}:*`;
			const dependencies =
				typeof union === 'undefined'
					? []
					: union
							.entries()
							.filter(
								([id]) => id === whole || Object.hasOwn(plugin.dependencies, id),
							)
							.toArray()
							.sort(([a], [b]) => ascending(a, b));
			return [name, { ...link, dependencies: Object.fromEntries(dependencies) }];
		}),
	);
}

/**
 * Each plugin of a set with its surface digest and its scope digest. A plugin that the plugin source
 * does not have is absent. Execution spreads over the plugins that it has.
 */
export function chainOf(digests: SourceDigests, set: readonly string[]) {
	const present = set.reduce<PresentPlugin[]>((found, name) => {
		if (!Object.hasOwn(digests, name)) return found;

		const plugin = digests[name];
		if (typeof plugin !== 'undefined') found.push({ ...plugin, name });
		return found;
	}, []);
	return surfaceDigests(present);
}
