import {
	difference,
	rate,
	type ComparisonDecision,
	type Difference,
	type PassCount,
	type PinComparison,
	type Policy,
	type Requirement,
} from '@ascendo/reporter';

import type { Condition } from './condition.ts';
import type { ComparedCaseSummary } from './score/index.ts';

interface Evidence {
	readonly plugin?: PassCount | undefined;
	readonly baseline?: PassCount | undefined;
	readonly pinnedPlugin?: PassCount | undefined;
	readonly pinnedBaseline?: PassCount | undefined;
	readonly missing?: undefined | 'missing-pin' | 'unmatched-case';
}

/** Only the Conditions used by the policy need complete current evidence. */
export function compareRequirements(
	requirements: readonly Requirement[],
	{ id, baseline, plugin }: Pick<ComparedCaseSummary, 'id' | 'baseline' | 'plugin'>,
	runs: readonly {
		readonly condition: Condition;
		readonly status: 'interrupted' | 'errored' | 'completed';
	}[],
	pin: Pick<PinComparison, 'cases' | 'graders'> | undefined,
) {
	const active = new Set<Policy>();
	for (const { policy, limit } of requirements) {
		if (limit !== null) active.add(policy);
	}

	if (active.size === 0) {
		return requirements.map(requirement => decideComparison(requirement, {}));
	}

	const incomplete = new Set<Condition>();
	for (const { condition, status } of runs) {
		if (status !== 'completed') incomplete.add(condition);
	}

	const needsBaseline = active.has('minPassRateChange') || active.has('maxEffectDrop');
	const currentPlugin = incomplete.has('plugin')
		? null
		: new Map(plugin.graders.values().map(({ id, summary }) => [id, summary]));
	const currentBaseline =
		!needsBaseline || incomplete.has('baseline')
			? null
			: new Map(baseline.graders.values().map(({ id, summary }) => [id, summary]));

	let missing: Evidence['missing'];
	let history: PinComparison['graders'];
	if (typeof pin === 'undefined') {
		missing = 'missing-pin';
	} else {
		if (!Object.hasOwn(pin.cases, id)) missing = 'unmatched-case';
		history = pin.graders;
	}

	const pinned =
		typeof history === 'undefined' || !Object.hasOwn(history, id)
			? null
			: (history[id] ?? null);
	const needsPin = active.has('maxPassRateDrop') || active.has('maxEffectDrop');
	const pinnedPlugin =
		pinned === null || !needsPin
			? null
			: new Map(pinned.plugin.values().map(tally => [tally.id, tally]));
	const pinnedBaseline =
		pinned === null || !active.has('maxEffectDrop')
			? null
			: new Map(pinned.baseline.values().map(tally => [tally.id, tally]));

	return requirements.map(requirement => {
		const { grader } = requirement;
		return decideComparison(requirement, {
			plugin: currentPlugin?.get(grader),
			baseline: currentBaseline?.get(grader),
			pinnedPlugin: pinnedPlugin?.get(grader),
			pinnedBaseline: pinnedBaseline?.get(grader),
			missing,
		});
	});
}

/** Compare exact proportions before converting the signed Change for display. */
export function decideComparison(
	{ limit, ...requirement }: Requirement,
	evidence: Evidence,
): ComparisonDecision {
	if (limit === null) return { ...requirement, limit, decision: 'cleared' };

	const active = { ...requirement, limit };
	const { policy } = active;
	const plugin = rate(evidence.plugin);
	if (typeof plugin === 'undefined') {
		return { ...active, decision: 'unresolved', reason: 'incomplete-plugin' };
	}

	const per = BigInt(limit.per);
	const passes = BigInt(limit.passes);
	const perfect = { numerator: 1n, denominator: 1n };
	let change: Difference;
	let ceiling: Difference | undefined;
	switch (policy) {
		case 'minPassRateChange': {
			const baseline = rate(evidence.baseline);
			if (typeof baseline === 'undefined') {
				return { ...active, decision: 'unresolved', reason: 'incomplete-baseline' };
			}
			change = difference(plugin, baseline);
			ceiling = difference(perfect, baseline);
			break;
		}
		case 'maxPassRateDrop':
		case 'maxEffectDrop': {
			if (typeof evidence.missing !== 'undefined') {
				return { ...active, decision: 'unresolved', reason: evidence.missing };
			}

			const previous = rate(evidence.pinnedPlugin);
			if (typeof previous === 'undefined') {
				return { ...active, decision: 'unresolved', reason: 'missing-pinned-plugin' };
			}
			if (policy === 'maxPassRateDrop') {
				change = difference(plugin, previous);
				break;
			}

			const baseline = rate(evidence.baseline);
			if (typeof baseline === 'undefined') {
				return { ...active, decision: 'unresolved', reason: 'incomplete-baseline' };
			}

			const pinnedBaseline = rate(evidence.pinnedBaseline);
			if (typeof pinnedBaseline === 'undefined') {
				return { ...active, decision: 'unresolved', reason: 'missing-pinned-baseline' };
			}

			const pinnedEffect = difference(previous, pinnedBaseline);
			change = difference(difference(plugin, baseline), pinnedEffect);
			ceiling = difference(difference(perfect, baseline), pinnedEffect);
			break;
		}
	}

	const minimum = policy === 'minPassRateChange' ? passes : -passes;
	return typeof ceiling !== 'undefined' && ceiling.numerator * per < minimum * ceiling.denominator
		? {
				...active,
				decision: 'unattainable',
				ceiling: ceiling.value,
				change: change.value,
			}
		: {
				...active,
				decision:
					change.numerator * per < minimum * change.denominator ? 'failed' : 'passed',
				change: change.value,
			};
}
