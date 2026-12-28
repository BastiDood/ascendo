import { Memo } from '@ascendo/adapter/memo';
import {
	absoluteEvidence,
	difference,
	type ComparisonDecision,
	type Declaration,
	type Difference,
	type Enforcement,
	type Finding,
	type FinishedRun,
	type GraderOutcome,
	type InterruptedRun,
	type PassCount,
	type PinComparison,
	type Requirement,
} from '@ascendo/reporter';
import type { DistributedPick } from 'type-fest';

interface Cleared extends Declaration {
	readonly limit: null;
}
export type Limit = DistributedPick<Finding, 'grader' | 'source' | 'policy' | 'limit'> | Cleared;

export type EnforcedRun =
	| InterruptedRun
	| Pick<FinishedRun, 'case' | 'attempt' | 'status' | 'condition' | 'graders'>;

interface Comparisons {
	readonly id: string;
	readonly requirements: readonly Requirement[];
	readonly pin?: Pick<PinComparison, 'cases' | 'graders'> | undefined;
}

interface Sample extends PassCount {
	readonly unknown?: number;
}

/** The outcomes of one Grader. A Grader that the Pin does not have has no Runs there. */
interface PinnedSamples {
	readonly plugin: Sample;
	readonly baseline: Sample;
}

interface Evidence {
	readonly plugin: Sample;
	readonly baseline: Sample;
	readonly pinned: PinnedSamples | 'missing-pin' | 'unmatched-case';
}

const NO_RUNS = { baseline: 0, plugin: 0 };

/** Evaluate the final Runs once. Keep declarations even when no Attempt could start. */
export function caseEnforcement(
	limits: readonly Limit[],
	runs: readonly EnforcedRun[],
	{ id, requirements, pin }: Comparisons,
) {
	const byCondition = Map.groupBy(runs, ({ condition }) => condition);
	const pluginRuns = byCondition.get('plugin') ?? [];
	const plugin = new Memo((grader: string) => sampleOf(grader, pluginRuns));
	const passed: Finding[] = [];
	const failed: Finding[] = [];
	const unresolved: Finding[] = [];
	const cleared: Declaration[] = [];
	const findings = { passed, failed, unresolved, cleared };
	for (const requirement of limits) {
		const { grader, policy, source } = requirement;

		if (requirement.limit === null) {
			cleared.push({ grader, policy, source });
			continue;
		}

		const { runs, misses, incomplete, unavailable, interrupted } = plugin.get(grader);
		const finding = {
			...requirement,
			runs: runs - interrupted,
			interrupted,
			misses,
			incomplete,
			unavailable,
		};
		findings[decideAbsolute(finding)].push(finding);
	}

	const blocked = pluginRuns
		.values()
		.filter(({ status }) => status === 'blocked')
		.map(({ attempt }) => attempt)
		.toArray();
	const baselineRuns = byCondition.get('baseline') ?? [];
	const baseline = new Memo((grader: string) => sampleOf(grader, baselineRuns));
	const previous = pinnedGraders(pin, id);
	const { baseline: newBaseline, plugin: newPlugin } = pin?.cases[id]?.fresh ?? NO_RUNS;
	const comparisons = requirements.map(requirement => {
		const { grader, policy } = requirement;
		const current = { plugin: plugin.get(grader), baseline: baseline.get(grader) };

		if (typeof previous === 'string') {
			return decideComparison(requirement, { ...current, pinned: previous });
		}

		const pinned = {
			plugin: pinnedSample(grader, previous.plugin),
			baseline: pinnedSample(grader, previous.baseline),
		};

		if (policy === 'minPassRateChange') {
			return decideComparison(requirement, { ...current, pinned });
		}

		const { current: ownPlugin, pinned: oldPlugin } = sincePin(
			current.plugin,
			pinned.plugin,
			newPlugin,
		);
		const { current: ownBaseline, pinned: oldBaseline } = sincePin(
			current.baseline,
			pinned.baseline,
			newBaseline,
		);
		return decideComparison(requirement, {
			plugin: ownPlugin,
			baseline: ownBaseline,
			pinned: { plugin: oldPlugin, baseline: oldBaseline },
		});
	});

	return { ...findings, blocked, comparisons } satisfies Enforcement;
}

/**
 * The samples of one Condition as a comparison with the Pin reads them. A part of the pinned Runs says
 * nothing new about them. A Condition without a new Run thus did not change. Its unknown outcomes are the
 * same on both sides and cancel out. An interrupted Run could have been a new one.
 */
function sincePin(current: CurrentSample, pinned: Sample, fresh: number): ConditionSamples {
	const { passes, runs } = pinned;
	const isHeld = fresh === 0 && current.runs > 0 && current.interrupted === 0 && runs > 0;
	if (!isHeld) return { current, pinned };

	const known = { passes, runs };
	return { current: known, pinned: known };
}

interface ConditionSamples {
	readonly current: Sample;
	readonly pinned: Sample;
}

type CurrentSample = ReturnType<typeof sampleOf>;

/** Each planned Attempt contributes once to every Grader of its Condition. */
function sampleOf(grader: string, runs: readonly EnforcedRun[]) {
	let passes = 0;
	const misses: number[] = [];
	const incomplete: number[] = [];
	const unavailable: number[] = [];
	let interrupted = 0;
	for (const run of runs) {
		// Nothing tells how it would end. It is no result of the Grader.
		if (run.status === 'interrupted') {
			++interrupted;
			continue;
		}

		const { attempt } = run;
		const result = resultOf(grader, run);
		switch (result) {
			case 'passed':
				++passes;
				break;
			case 'failed':
				misses.push(attempt);
				break;
			case 'unavailable':
			case 'incomplete':
				incomplete.push(attempt);
				if (result === 'unavailable') unavailable.push(attempt);
				break;
		}
	}

	return {
		runs: runs.length,
		passes,
		unknown: incomplete.length + interrupted,
		misses,
		incomplete,
		unavailable,
		interrupted,
	};
}

function resultOf(grader: string, { graders, status }: Exclude<EnforcedRun, InterruptedRun>) {
	const grade = graders.find(({ id }) => id === grader);
	return typeof grade === 'undefined' ? 'incomplete' : gradeResult(grade, status);
}

/** An errored Run can establish a failure. It cannot establish a pass. */
function gradeResult(grade: GraderOutcome, status: FinishedRun['status']) {
	if (grade.kind === 'check' && grade.value === null) return 'unavailable';
	if (grade.score < 1) return 'failed';
	return status === 'completed' ? 'passed' : 'incomplete';
}

function decideAbsolute(finding: Finding) {
	const { attempts, lower, upper, threshold } = absoluteEvidence(finding);
	if (attempts === 0) return 'unresolved';

	const denominator = BigInt(attempts);
	const per = BigInt(finding.limit.per);

	// A maximum failure rate is the same requirement as its complementary minimum pass rate.
	return finding.policy === 'maxFailureRate'
		? decide(
				{
					lower: { numerator: denominator - BigInt(upper), denominator },
					upper: { numerator: denominator - BigInt(lower), denominator },
				},
				{ numerator: per - BigInt(threshold), denominator: per },
			)
		: decide(
				{
					lower: { numerator: BigInt(lower), denominator },
					upper: { numerator: BigInt(upper), denominator },
				},
				{ numerator: BigInt(threshold), denominator: per },
			);
}

type PinnedGraders = NonNullable<PinComparison['graders']>[string];

function pinnedGraders(pin: Comparisons['pin'], id: string) {
	if (typeof pin === 'undefined') return 'missing-pin';

	const { cases, graders = {} } = pin;
	if (!Object.hasOwn(cases, id)) return 'unmatched-case';

	const none = { plugin: [], baseline: [] } satisfies PinnedGraders;
	return Object.hasOwn(graders, id) ? (graders[id] ?? none) : none;
}

function pinnedSample(grader: string, graders: PinnedGraders['plugin']): Sample {
	const tally = graders.find(({ id }) => id === grader);
	if (typeof tally === 'undefined') return { passes: 0, runs: 0 };

	const { passes, runs, unavailable = 0 } = tally;
	return { passes, runs, unknown: unavailable };
}

/** Compare exact proportions before converting the signed Change for display. */
export function decideComparison(
	{ limit, ...requirement }: Requirement,
	evidence: Evidence,
): ComparisonDecision {
	if (limit === null) return { ...requirement, limit, decision: 'cleared' };

	const active = { ...requirement, limit };
	const { policy } = active;
	const plugin = bounds(evidence.plugin);
	if (typeof plugin === 'undefined') {
		return { ...active, decision: 'unresolved', reason: 'incomplete-plugin' };
	}

	const perfect = { numerator: 1n, denominator: 1n };
	let range: Change;
	let ceiling: Difference | undefined;
	switch (policy) {
		case 'minPassRateChange': {
			const baseline = bounds(evidence.baseline);
			if (typeof baseline === 'undefined') {
				return { ...active, decision: 'unresolved', reason: 'incomplete-baseline' };
			}
			range = subtract(plugin, baseline);
			ceiling = difference(perfect, baseline.lower);
			break;
		}
		case 'maxPassRateDrop':
		case 'maxEffectDrop': {
			const { pinned } = evidence;
			if (typeof pinned === 'string') {
				return { ...active, decision: 'unresolved', reason: pinned };
			}

			const previous = bounds(pinned.plugin);
			if (typeof previous === 'undefined') {
				return { ...active, decision: 'unresolved', reason: 'missing-pinned-plugin' };
			}
			if (policy === 'maxPassRateDrop') {
				range = subtract(plugin, previous);
				break;
			}

			const baseline = bounds(evidence.baseline);
			if (typeof baseline === 'undefined') {
				return { ...active, decision: 'unresolved', reason: 'incomplete-baseline' };
			}

			const pinnedBaseline = bounds(pinned.baseline);
			if (typeof pinnedBaseline === 'undefined') {
				return { ...active, decision: 'unresolved', reason: 'missing-pinned-baseline' };
			}

			const pinnedEffect = subtract(previous, pinnedBaseline);
			range = subtract(subtract(plugin, baseline), pinnedEffect);
			ceiling = difference(difference(perfect, baseline.lower), pinnedEffect.lower);
			break;
		}
	}

	const numerator = BigInt(policy === 'minPassRateChange' ? limit.passes : -limit.passes);
	const denominator = BigInt(limit.per);
	const change = { lower: range.lower.value, upper: range.upper.value };
	if (
		typeof ceiling !== 'undefined' &&
		ceiling.numerator * denominator < numerator * ceiling.denominator
	) {
		return { ...active, decision: 'unattainable', ceiling: ceiling.value, change };
	}

	const decision = decide(range, { numerator, denominator });
	return decision === 'unresolved'
		? { ...active, decision, reason: 'uncertain', change }
		: { ...active, decision, change };
}

function bounds({ runs, passes, unknown = 0 }: Sample) {
	if (runs === 0) return;

	const denominator = BigInt(runs);
	return {
		lower: { numerator: BigInt(passes), denominator },
		upper: { numerator: BigInt(passes + unknown), denominator },
	};
}

type Change = ReturnType<typeof subtract>;
function subtract({ lower, upper }: Bounds, { lower: from, upper: to }: Bounds) {
	return {
		lower: difference(lower, to),
		upper: difference(upper, from),
	};
}

function decide({ lower, upper }: Bounds, { numerator, denominator }: Fraction) {
	if (lower.numerator * denominator >= numerator * lower.denominator) return 'passed';
	return upper.numerator * denominator < numerator * upper.denominator ? 'failed' : 'unresolved';
}

interface Fraction {
	readonly numerator: bigint;
	readonly denominator: bigint;
}

interface Bounds {
	readonly lower: Fraction;
	readonly upper: Fraction;
}
