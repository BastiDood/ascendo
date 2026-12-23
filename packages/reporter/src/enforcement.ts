import type { Merge } from 'type-fest';

import type { ComparisonReason, ComparisonDecision } from './comparisons.ts';
import type { Role } from './role.ts';
import type { Finding, Report, ReportedCase } from './schema.ts';

interface Evidence extends Pick<ReportedCase, 'id' | 'enforcement'> {
	readonly plugin: { readonly summary: { readonly runs: number } };
}

interface GateReport extends Pick<Report, 'stopped' | 'turnAssertions' | 'pin' | 'pinConflict'> {
	readonly cases: readonly Evidence[];
}

export interface GateInput {
	readonly harness: string;
	readonly report: GateReport;
}

interface Detail {
	readonly harness: string;
	readonly stopped: Report['stopped'];
	readonly failed: number;
	readonly unresolved: number;
	readonly regressions: readonly Role[];
	readonly pin: Report['pin'];
	readonly pinConflict: Report['pinConflict'];
}

type LocatedFinding = Merge<Finding, UnresolvedCase>;

/** Counts over planned Runs. Every unavailable outcome is also incomplete. */
export function absoluteEvidence({ policy, runs, misses, incomplete, limit }: Finding) {
	const resolved = runs - incomplete.length;

	switch (policy) {
		case 'minPassRate':
			return {
				lower: resolved - misses.length,
				upper: runs - misses.length,
				threshold: limit.passes,
			};
		case 'maxFailureRate':
			return {
				lower: misses.length,
				upper: misses.length + incomplete.length,
				threshold: limit.failures,
			};
		case 'minResolutionRate':
			return { lower: resolved, upper: resolved, threshold: limit.resolved };
	}
}

interface LocatedComparison extends Pick<ComparisonDecision, 'grader' | 'policy'> {
	readonly case: string;
	/** Absent when the change alone explains the decision. */
	readonly reason?: ComparisonReason;
}

const PRIORITY = ['interrupt', 'stopped', 'failed', 'regressed', 'unresolved', 'conflict'] as const;

type Reason = (typeof PRIORITY)[number];

export type CommandOutcome = ReturnType<typeof commandOutcome>;

/** Precedence applies across Harnesses. Retain diagnostics even when another reason wins. */
export function commandOutcome(reports: Iterable<GateInput>) {
	const reasons = new Set<Reason>();
	const details: Detail[] = [];
	for (const {
		harness,
		report: { stopped, turnAssertions, pin, pinConflict, cases },
	} of reports) {
		if (typeof pinConflict !== 'undefined') reasons.add('conflict');
		if (typeof stopped !== 'undefined') {
			reasons.add(stopped.reason === 'interrupt' ? 'interrupt' : 'stopped');
		}

		const { failed, unresolved } = enforcementFindings(cases);
		const invalid =
			turnAssertions?.reduce((count, { blocked }) => count + Number(blocked.length > 0), 0) ??
			0;
		if (failed.length + invalid > 0) reasons.add('failed');
		if (unresolved.length > 0) reasons.add('unresolved');

		const regressions =
			typeof stopped === 'undefined'
				? (pin?.plugin
						.filter(({ verdict }) => verdict === 'REGRESSED')
						.map(({ role }) => role) ?? [])
				: [];
		if (regressions.length > 0) reasons.add('regressed');
		details.push({
			harness,
			stopped,
			failed: failed.length + invalid,
			unresolved: unresolved.length,
			regressions,
			pin,
			pinConflict,
		});
	}
	return {
		reason: PRIORITY.find(reason => reasons.has(reason)) ?? ('success' as const),
		details,
	};
}

interface UnresolvedCase {
	readonly case: string;
}

export type EnforcementIssue = LocatedFinding | LocatedComparison | UnresolvedCase;

/** Include Cases omitted from comparisons. No completed Plugin Run leaves the Case unresolved even without a Grader. */
export function enforcementFindings(cases: Iterable<Evidence>) {
	const failed: (LocatedFinding | LocatedComparison)[] = [];
	const unresolved: EnforcementIssue[] = [];
	for (const { id, enforcement, plugin } of cases) {
		for (const finding of enforcement.failed) failed.push({ case: id, ...finding });

		for (const finding of enforcement.unresolved) unresolved.push({ case: id, ...finding });

		if (plugin.summary.runs === 0) unresolved.push({ case: id });

		const { comparisons } = enforcement;
		if (typeof comparisons === 'undefined') continue;
		for (const comparison of comparisons) {
			const { grader, policy } = comparison;

			switch (comparison.decision) {
				case 'passed':
				case 'cleared':
					break;
				case 'failed':
					failed.push({ case: id, grader, policy });
					break;
				case 'unattainable':
					failed.push({ case: id, grader, policy, reason: 'unattainable' });
					break;
				case 'unresolved':
					unresolved.push({ case: id, grader, policy, reason: comparison.reason });
					break;
			}
		}
	}
	return { failed, unresolved };
}
