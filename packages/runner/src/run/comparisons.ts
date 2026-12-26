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
import type { DistributedPick, Writable } from 'type-fest';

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

interface Evidence {
	readonly plugin?: Sample | undefined;
	readonly baseline?: Sample | undefined;
	readonly pinnedPlugin?: Sample | undefined;
	readonly pinnedBaseline?: Sample | undefined;
	readonly missing?: undefined | 'missing-pin' | 'unmatched-case';
}

/** Evaluate the final Wave once. Keep declarations even when no Attempt could start. */
export function caseEnforcement(
	limits: readonly Limit[],
	runs: readonly EnforcedRun[],
	{ id, requirements, pin }: Comparisons,
) {
	const ids = new Set(limits.values().map(({ grader }) => grader));
	for (const { grader } of requirements) ids.add(grader);

	const byCondition = Map.groupBy(runs, ({ condition }) => condition);
	const pluginRuns = byCondition.get('plugin') ?? [];
	const plugin = collect(ids, pluginRuns);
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

		const sample = plugin.get(grader);
		if (typeof sample === 'undefined') throw new TypeError(`Missing Grader \`${grader}\`.`);

		const { runs, misses, incomplete, unavailable } = sample;
		const finding = { ...requirement, runs, misses, incomplete, unavailable };
		findings[decideAbsolute(finding)].push(finding);
	}

	const blocked = pluginRuns
		.values()
		.filter(({ status }) => status === 'blocked')
		.map(({ attempt }) => attempt)
		.toArray();
	const enforcement: Writable<Enforcement> = { ...findings, blocked };

	if (requirements.length === 0) return enforcement;

	const baseline = collect(ids, byCondition.get('baseline') ?? []);

	let missing: Evidence['missing'];
	let pinned: NonNullable<PinComparison['graders']>[string] | undefined;
	if (typeof pin === 'undefined') {
		missing = 'missing-pin';
	} else if (Object.hasOwn(pin.cases, id)) {
		const { graders } = pin;
		if (typeof graders !== 'undefined' && Object.hasOwn(graders, id)) pinned = graders[id];
	} else {
		missing = 'unmatched-case';
	}

	const { plugin: previous = [], baseline: reference = [] } = pinned ?? {};
	const pinnedPlugin = pinnedSamples(previous);
	const pinnedBaseline = pinnedSamples(reference);

	enforcement.comparisons = requirements.map(requirement => {
		const { grader } = requirement;
		return decideComparison(requirement, {
			plugin: plugin.get(grader),
			baseline: baseline.get(grader),
			pinnedPlugin: pinnedPlugin.get(grader),
			pinnedBaseline: pinnedBaseline.get(grader),
			missing,
		});
	});

	return enforcement;
}

/** Each planned Attempt contributes once to every Grader of its Condition. */
function collect(ids: ReadonlySet<string>, runs: readonly EnforcedRun[]) {
	const samples = new Map<
		string,
		{
			runs: number;
			passes: number;
			unknown: number;
			misses: number[];
			incomplete: number[];
			unavailable: number[];
		}
	>();
	for (const id of ids) {
		samples.set(id, {
			runs: runs.length,
			passes: 0,
			unknown: 0,
			misses: [],
			incomplete: [],
			unavailable: [],
		});
	}

	for (const run of runs) {
		const grades = run.status === 'interrupted' ? [] : run.graders;
		const results = new Map(grades.values().map(grade => [grade.id, grade]));

		for (const [id, sample] of samples) {
			const grade = results.get(id);
			const result =
				run.status === 'interrupted' || typeof grade === 'undefined'
					? 'incomplete'
					: gradeResult(grade, run.status);

			switch (result) {
				case 'passed':
					++sample.passes;
					break;
				case 'failed':
					sample.misses.push(run.attempt);
					break;
				case 'unavailable':
				case 'incomplete':
					++sample.unknown;
					sample.incomplete.push(run.attempt);
					if (result === 'unavailable') sample.unavailable.push(run.attempt);
					break;
			}
		}
	}

	return samples;
}

/** An errored Run can establish a failure. It cannot establish a pass. */
export function gradeResult(grade: GraderOutcome, status: FinishedRun['status']) {
	if (grade.kind === 'check' && grade.value === null) return 'unavailable';
	if (grade.score < 1) return 'failed';
	return status === 'completed' ? 'passed' : 'incomplete';
}

function decideAbsolute(finding: Finding) {
	if (finding.runs === 0) return 'unresolved';

	const { lower, upper, threshold } = absoluteEvidence(finding);
	const denominator = BigInt(finding.runs);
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

function pinnedSamples(graders: NonNullable<PinComparison['graders']>[string]['plugin']) {
	const samples = new Map<string, Sample>();
	for (const { id, passes, runs, unavailable = 0, errored } of graders) {
		const { runs: errors = 0, failures = 0 } = errored ?? {};
		samples.set(id, { passes, runs: runs + errors, unknown: unavailable + errors - failures });
	}

	return samples;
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
			if (typeof evidence.missing !== 'undefined') {
				return { ...active, decision: 'unresolved', reason: evidence.missing };
			}

			const previous = bounds(evidence.pinnedPlugin);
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

			const pinnedBaseline = bounds(evidence.pinnedBaseline);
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

function bounds(sample: Sample | undefined) {
	if (typeof sample === 'undefined' || sample.runs === 0) return;

	const { runs, passes, unknown = 0 } = sample;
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
