import type { PassRate } from '#contract/grade.ts';

import type { Condition } from './condition.ts';
import type { PinComparison } from './pin/index.ts';
import type { ComparedCaseSummary } from './score/index.ts';

export const POLICIES = ['minPassRateChange', 'maxPassRateDrop', 'maxEffectDrop'] as const;

export type Policy = (typeof POLICIES)[number];

export const POLICY_LABELS = {
	minPassRateChange: 'Minimum Plugin Effect',
	maxPassRateDrop: 'Maximum Plugin Pass Rate Drop Since Pin',
	maxEffectDrop: 'Maximum Plugin Effect Drop Since Pin',
} as const satisfies Record<Policy, string>;

export const COMPARISON_REASONS = {
	'incomplete-plugin': 'Incomplete Plugin Runs',
	'incomplete-baseline': 'Incomplete Baseline Runs',
	'missing-pin': 'No Current Pin',
	'unmatched-case': 'No Matching Case in Pin',
	'missing-pinned-plugin': 'Missing Pinned Plugin Pass Rate',
	'missing-pinned-baseline': 'Missing Pinned Baseline Pass Rate',
	unattainable: 'Unattainable',
} as const;

type Gap = Exclude<keyof typeof COMPARISON_REASONS, 'unattainable'>;

export interface Requirement {
	readonly grader: string;
	readonly source: string;
	readonly policy: Policy;
	readonly limit: PassRate | null;
}

interface Active extends Requirement {
	readonly limit: PassRate;
}

interface Cleared extends Requirement {
	readonly limit: null;
	readonly decision: 'cleared';
	readonly reason?: never;
	readonly change?: never;
}

interface Unresolved extends Active {
	readonly decision: 'unresolved';
	readonly reason: Gap;
	readonly change?: never;
}

interface Measured extends Active {
	readonly change: number;
	readonly decision: 'passed' | 'failed';
	readonly reason?: never;
}

interface Unattainable extends Active {
	readonly decision: 'failed';
	readonly change: number;
	/** The greatest possible Change at the observed Baseline. */
	readonly ceiling: number;
	readonly reason: 'unattainable';
}

export type ComparisonDecision = Cleared | Unresolved | Measured | Unattainable;

export interface PassCount {
	readonly passes: number;
	readonly runs: number;
}

interface Fraction {
	readonly numerator: bigint;
	readonly denominator: bigint;
}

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
		: new Map(plugin.graders.map(({ id, summary }) => [id, summary]));
	const currentBaseline =
		!needsBaseline || incomplete.has('baseline')
			? null
			: new Map(baseline.graders.map(({ id, summary }) => [id, summary]));

	let missing: Evidence['missing'];
	if (typeof pin === 'undefined') missing = 'missing-pin';
	else if (!Object.hasOwn(pin.cases, id)) missing = 'unmatched-case';

	const history = pin?.graders;
	const pinned =
		typeof history === 'undefined' || !Object.hasOwn(history, id)
			? null
			: (history[id] ?? null);
	const needsPin = active.has('maxPassRateDrop') || active.has('maxEffectDrop');
	const pinnedPlugin =
		pinned === null || !needsPin
			? null
			: new Map(pinned.plugin.map(tally => [tally.id, tally]));
	const pinnedBaseline =
		pinned === null || !active.has('maxEffectDrop')
			? null
			: new Map(pinned.baseline.map(tally => [tally.id, tally]));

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
				decision: 'failed',
				reason: 'unattainable',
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

export function rate(sample: PassCount | undefined) {
	if (typeof sample === 'undefined' || sample.runs === 0) return;
	return { numerator: BigInt(sample.passes), denominator: BigInt(sample.runs) };
}

interface Difference extends Fraction {
	readonly value: number;
}

/** Keep exact operands for subsequent comparisons. Round only the displayed value. */
export function difference(
	{ numerator: a, denominator: b }: Fraction,
	{ numerator: c, denominator: d }: Fraction,
) {
	const numerator = a * d - c * b;
	const denominator = b * d;
	return { numerator, denominator, value: Number(numerator) / Number(denominator) };
}
