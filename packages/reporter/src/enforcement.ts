import type { IterableElement, Writable } from 'type-fest';

import type { ComparisonReason } from './comparisons.ts';
import { isPrerequisiteRun } from './messages.ts';
import type { Role } from './role.ts';
import type { Finding, PinComparison, Report, ReportedCase } from './schema.ts';
import { erroredRuns, type ErroredRuns, type RunStatus } from './verdicts.ts';

interface Evidence extends Pick<ReportedCase, 'id' | 'enforcement'> {
	readonly plugin: { readonly summary: { readonly runs: number } };
}

interface GateReport extends Pick<Report, 'stopped' | 'pin' | 'pinConflict'> {
	readonly cases: readonly Evidence[];
	readonly runs: Iterable<RunStatus>;
}

export interface GateInput {
	readonly harness: string;
	readonly report: GateReport;
}

interface Regression {
	readonly pin: PinComparison;
	/** The Roles whose Plugin Runs regressed against the Pin. */
	readonly roles: readonly Role[];
}

interface Detail<T extends GateInput> {
	readonly input: T;
	/** Absent when no Run errored. */
	readonly errored?: ErroredRuns;
	readonly failed: number;
	readonly unresolved: number;
	/** Absent for a stopped report and without a regression. */
	readonly regressed?: Regression;
}

/**
 * Counts over all Attempts with the interrupted ones. Every unavailable outcome is also incomplete. An
 * interrupted Attempt could have ended either way.
 */
export function absoluteEvidence({
	policy,
	runs,
	interrupted,
	misses,
	incomplete,
	limit,
}: Finding) {
	const resolved = runs - incomplete.length;
	const attempts = runs + interrupted;

	switch (policy) {
		case 'minPassRate':
			return {
				attempts,
				lower: resolved - misses.length,
				upper: attempts - misses.length,
				threshold: limit.passes,
			};
		case 'maxFailureRate':
			return {
				attempts,
				lower: misses.length,
				upper: misses.length + incomplete.length + interrupted,
				threshold: limit.failures,
			};
		case 'minResolutionRate':
			return {
				attempts,
				lower: resolved,
				upper: resolved + interrupted,
				threshold: limit.resolved,
			};
	}
}

type Reason = (typeof PRIORITY)[number];
const PRIORITY = [
	'interrupt',
	'stopped',
	'errored',
	'failed',
	'regressed',
	'unresolved',
	'conflict',
] as const;

export type CommandOutcome<T extends GateInput = GateInput> = ReturnType<typeof commandOutcome<T>>;

/** Precedence applies across Harnesses. Retain diagnostics even when another reason wins. */
export function commandOutcome<T extends GateInput>(reports: Iterable<T>) {
	const reasons = new Set<Reason>();
	const details: Detail<T>[] = [];
	for (const input of reports) {
		const { stopped, pin, pinConflict, cases, runs } = input.report;
		if (typeof pinConflict !== 'undefined') reasons.add('conflict');
		if (typeof stopped !== 'undefined') {
			reasons.add(stopped.reason === 'interrupt' ? 'interrupt' : 'stopped');
		}

		let failed = 0;
		let unresolved = 0;
		for (const entry of cases) {
			for (const issue of enforcementFindings(entry)) {
				if (issue.severity === 'failed') ++failed;
				else ++unresolved;
			}
		}

		if (failed > 0) reasons.add('failed');
		if (unresolved > 0) reasons.add('unresolved');

		const detail: Writable<Detail<T>> = {
			input,
			failed,
			unresolved,
		};
		const errored = erroredRuns(runs);
		if (typeof errored !== 'undefined') {
			reasons.add('errored');
			detail.errored = errored;
		}
		if (typeof stopped === 'undefined' && typeof pin !== 'undefined') {
			const roles = pin.plugin
				.filter(({ verdict }) => verdict === 'REGRESSED')
				.map(({ role }) => role);
			if (roles.length > 0) {
				reasons.add('regressed');
				detail.regressed = { pin, roles };
			}
		}
		details.push(detail);
	}
	return {
		reason: PRIORITY.find(reason => reasons.has(reason)) ?? ('success' as const),
		details,
	};
}

export type SummaryIssues = ReturnType<typeof summaryIssues>;
export function summaryIssues(
	cases: Iterable<Evidence>,
	runsOf: (id: string) => Report['runs'] | undefined,
) {
	const failed: EnforcementIssue[] = [];
	const pluginGaps: EnforcementIssue[] = [];
	const referenceGaps: EnforcementIssue[] = [];
	for (const entry of cases) {
		for (const issue of caseIssues(entry, runsOf(entry.id) ?? [])) {
			switch (issue.severity) {
				case 'failed':
					failed.push(issue);
					break;
				case 'plugin':
					pluginGaps.push(issue);
					break;
				case 'reference':
					referenceGaps.push(issue);
					break;
			}
		}
	}
	return { failed, pluginGaps, referenceGaps };
}

export type EnforcementIssue = IterableElement<ReturnType<typeof caseIssues>>;
/** A prerequisite explains its dependent Runs together. Keep independent failures and missing references. */
export function* caseIssues(entry: Evidence, runs: Report['runs']) {
	let explained = false;
	let onlyPrerequisites: boolean | undefined;
	for (const issue of enforcementFindings(entry)) {
		if ('blocked' in issue) continue;
		if (issue.severity === 'plugin') {
			onlyPrerequisites ??=
				runs.some(({ condition }) => condition === 'plugin') &&
				runs.every(run => run.condition === 'baseline' || isPrerequisiteRun(run));
			if (onlyPrerequisites || (explained && !('grader' in issue))) continue;
			explained = true;
		}
		yield issue;
	}
}

/** Enforcement counts every independent reason even when the report groups affected Cases. */
function* enforcementFindings({
	id,
	enforcement: { blocked, comparisons, failed, unresolved },
	plugin,
}: Evidence) {
	if (blocked.length > 0) yield { case: id, blocked, severity: 'failed' } as const;
	for (const finding of failed) yield { case: id, ...finding, severity: 'failed' } as const;

	for (const finding of unresolved) yield { case: id, ...finding, severity: 'plugin' } as const;

	for (const comparison of comparisons) {
		const { grader, policy } = comparison;

		switch (comparison.decision) {
			case 'passed':
			case 'cleared':
				break;
			case 'failed':
				yield { case: id, grader, policy, severity: 'failed' } as const;
				break;
			case 'unattainable':
				yield {
					case: id,
					grader,
					policy,
					severity: 'failed',
					reason: 'unattainable',
					ceiling: comparison.ceiling,
				} as const;
				break;
			case 'unresolved':
				yield {
					case: id,
					grader,
					policy,
					severity: hasPluginGap(comparison.reason) ? 'plugin' : 'reference',
					reason: comparison.reason,
				} as const;
				break;
		}
	}

	if (plugin.summary.runs === 0) yield { case: id, severity: 'plugin' } as const;
}

/** A comparison without reference data cannot establish a current Plugin gap. */
function hasPluginGap(reason: Exclude<ComparisonReason, 'unattainable'>) {
	switch (reason) {
		case 'incomplete-plugin':
		case 'uncertain-plugin':
			return true;
		case 'uncertain-reference':
		case 'incomplete-baseline':
		case 'missing-pin':
		case 'unmatched-case':
		case 'missing-pinned-plugin':
		case 'missing-pinned-baseline':
			return false;
	}
}
