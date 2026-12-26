import type { Merge } from 'type-fest';

import type { ComparisonReason, ComparisonDecision } from './comparisons.ts';
import type { Role } from './role.ts';
import type { Finding, Report, ReportedCase } from './schema.ts';

interface Evidence extends Pick<ReportedCase, 'id' | 'enforcement'> {
	readonly plugin: { readonly summary: { readonly runs: number } };
}

interface GateReport extends Pick<Report, 'stopped' | 'pin' | 'pinConflict'> {
	readonly cases: readonly Evidence[];
}

export interface GateInput {
	readonly harness: string;
	readonly report: GateReport;
}

interface Detail<T extends GateInput> {
	readonly input: T;
	readonly failed: number;
	readonly unresolved: number;
	readonly regressions: readonly Role[];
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

type Reason = (typeof PRIORITY)[number];
const PRIORITY = ['interrupt', 'stopped', 'failed', 'regressed', 'unresolved', 'conflict'] as const;

export type CommandOutcome<T extends GateInput = GateInput> = ReturnType<typeof commandOutcome<T>>;

/** Precedence applies across Harnesses. Retain diagnostics even when another reason wins. */
export function commandOutcome<T extends GateInput>(reports: Iterable<T>) {
	const reasons = new Set<Reason>();
	const details: Detail<T>[] = [];
	for (const input of reports) {
		const { stopped, pin, pinConflict, cases } = input.report;
		if (typeof pinConflict !== 'undefined') reasons.add('conflict');
		if (typeof stopped !== 'undefined') {
			reasons.add(stopped.reason === 'interrupt' ? 'interrupt' : 'stopped');
		}

		const { failed, unresolved } = enforcementFindings(cases);
		if (failed.length > 0) reasons.add('failed');
		if (unresolved.length > 0) reasons.add('unresolved');

		const regressions =
			typeof stopped === 'undefined'
				? (pin?.plugin
						.filter(({ verdict }) => verdict === 'REGRESSED')
						.map(({ role }) => role) ?? [])
				: [];
		if (regressions.length > 0) reasons.add('regressed');
		details.push({
			input,
			failed: failed.length,
			unresolved: unresolved.length,
			regressions,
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

/** The next message made no sense in these Plugin Attempts. */
interface BlockedCase extends UnresolvedCase {
	readonly blocked: readonly number[];
}

type FailedIssue = LocatedFinding | LocatedComparison | BlockedCase;

export type EnforcementIssue = FailedIssue | UnresolvedCase;

/** Include Cases omitted from comparisons. No Counted Plugin Run leaves the Case unresolved even without a requirement. */
export function enforcementFindings(cases: Iterable<Evidence>) {
	const failed: FailedIssue[] = [];
	const unresolved: EnforcementIssue[] = [];
	for (const { id, enforcement, plugin } of cases) {
		const { blocked } = enforcement;
		if (blocked.length > 0) failed.push({ case: id, blocked });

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
