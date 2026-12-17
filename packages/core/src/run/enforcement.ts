import type { Finding, Report, ReportedCase } from './report.ts';
import type { Role } from './role.ts';

interface Evidence extends Pick<ReportedCase, 'id' | 'enforcement'> {
	readonly plugin: { readonly summary: { readonly runs: number } };
}

interface GateReport extends Pick<Report, 'stopped' | 'pin'> {
	readonly cases: readonly Evidence[];
}

interface GateInput {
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
}

interface LocatedFinding extends Finding {
	readonly case: string;
}

const PRIORITY = ['interrupt', 'stopped', 'failed', 'regressed', 'unresolved', 'conflict'] as const;

type Reason = (typeof PRIORITY)[number];

/** Precedence applies across Harnesses. Retain diagnostics even when another reason wins. */
export function commandOutcome(reports: Iterable<GateInput>, conflicted: boolean) {
	const reasons = new Set<Reason>();
	if (conflicted) reasons.add('conflict');
	const details: Detail[] = [];
	for (const {
		harness,
		report: { stopped, pin, cases },
	} of reports) {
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
			harness,
			stopped,
			failed: failed.length,
			unresolved: unresolved.length,
			regressions,
			pin,
		});
	}
	return {
		reason: PRIORITY.find(reason => reasons.has(reason)) ?? ('success' as const),
		details,
	};
}

/** Include Cases omitted from comparisons. No completed Plugin Run leaves the Case unresolved even without a Grader. */
export function enforcementFindings(cases: Iterable<Evidence>) {
	const failed: LocatedFinding[] = [];
	const unresolved: (LocatedFinding | { readonly case: string })[] = [];
	for (const { id, enforcement, plugin } of cases) {
		for (const finding of enforcement.failed) failed.push({ case: id, ...finding });
		for (const finding of enforcement.unresolved) unresolved.push({ case: id, ...finding });
		if (plugin.summary.runs === 0) unresolved.push({ case: id });
	}
	return { failed, unresolved };
}
