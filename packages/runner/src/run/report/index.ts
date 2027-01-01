import {
	POLICIES,
	erroredRuns,
	REPORT_VERSION,
	type CostTotals,
	type HarnessVersions,
	type Mode,
	type PinComparison,
	type PinConflict,
	type PlannedInputs,
	type Report,
	type ReportedCase,
	type Requirement,
	type RunRecord,
	type Settings,
	type Stop,
} from '@ascendo/reporter';
import type { Writable } from 'type-fest';

import type { Reuse } from '#reuse/index.ts';
import { limitsOf } from '#schedule/limits.ts';
import {
	compareCases,
	compareRoles,
	judgedCases,
	judgeRoles,
	CONFIDENCE,
	type CaseInput,
	type ComparedCase,
	type ReadCase,
} from '#score/index.ts';
import {
	conversationOf,
	gradersOf,
	triggersFor,
	type Case,
	type CaseGraders,
	type DeclaredTriggers,
} from '#suite/discover/index.ts';
import type { PlannedConversation } from '#suite/plan.ts';
import { staleRunsOf } from '#versions/index.ts';

import { caseEnforcement, type Limit } from './comparisons.ts';
import { compareWithPin, type Pin } from './pin/index.ts';

export type { FinishedRun, InterruptedRun } from '@ascendo/reporter';
export type { Report, ReportedCase, RunRecord };

interface LinkedCase extends Pick<Case, 'id'> {
	readonly after?: LinkedCase | undefined;
}

interface ReportCaseInput extends CaseInput, CaseGraders, LinkedCase {}

/** A Case with its Triggers for every Harness of the Suite. */
interface DeclaredCase extends ReportCaseInput {
	readonly triggers: DeclaredTriggers;
}

interface ReportedConversation {
	readonly planned: Pick<PlannedConversation, 'condition'>;
	/** By the ID of the Case. A Case that no step of the Scheduler wanted is absent. */
	readonly reuse: ReadonlyMap<string, Reuse>;
}

export interface ReportInput {
	readonly id: string;
	readonly suite: string;
	readonly globs: readonly string[];
	readonly startedAt: string;
	readonly mode: Mode;
	readonly settings: Settings;
	readonly versions: HarnessVersions;
	readonly cases: readonly DeclaredCase[];
	/** The Runs of each Case are ordered by Condition and then by Attempt. */
	readonly runs: readonly RunRecord[];
	/** Why each conversation reused its sessions or ran them. */
	readonly conversations: Iterable<ReportedConversation>;
	readonly stopped?: Stop | undefined;
	readonly cost: CostTotals;
	/** What the invocation compares with the pin; the runs give the versions. */
	readonly inputs: PlannedInputs;
	/** Absent without a pin. */
	readonly pinned?: Pin | undefined;
	readonly pinConflict?: PinConflict | undefined;
}

export function buildReport({
	id,
	suite,
	globs,
	startedAt,
	mode,
	settings,
	versions,
	cases,
	runs,
	conversations,
	stopped,
	cost,
	inputs: shared,
	pinned,
	pinConflict,
}: ReportInput) {
	const { minRuns, maxRuns } = limitsOf(mode, settings.maxRuns);
	const byCase = Map.groupBy(runs, ({ case: evalCase }) => evalCase);
	const sorted: RunRecord[] = [];
	for (const { id } of cases) {
		const own = byCase.get(id);
		if (typeof own !== 'undefined') sorted.push(...own);
	}

	const finished = sorted.filter(run => run.status !== 'interrupted');
	const { harness } = settings.run;
	const compared = compareCases(
		byCase,
		cases.map(({ triggers, ...evalCase }) => {
			const { checked } = triggers;
			const expected = triggersFor(harness, triggers).toArray();
			return Object.assign(evalCase, { triggers: { checked, expected } });
		}),
	);
	const summaries = compared.map(({ summary }) => summary);
	const read = cases.map((evalCase): ReadCase => {
		const [{ id: root }] = conversationOf<LinkedCase>(evalCase);
		const { id, role } = evalCase;
		return { id, root, role };
	});
	// An error says nothing about the Plugin. The other Runs are no longer the planned sample.
	const isJudged = typeof erroredRuns(sorted) === 'undefined';
	const { inputs, pin } = compareWithPin({
		shared,
		finished,
		runs: sorted,
		cases: read,
		pinned,
		isJudged,
	});

	const report: Writable<Report> = {
		version: REPORT_VERSION,
		mode,
		id,
		suite,
		globs,
		startedAt,
		settings,
		versions,
		stale: staleRunsOf(finished, versions),
		confidence: CONFIDENCE,
		runs: sorted,
		cost,
		cases: reportedCases({ compared, conversations, runs: byCase, pin }),
		roles: compareRoles(summaries),
		verdicts: isJudged ? judgeRoles(judgedCases(read, sorted), minRuns, settings.maxRuns) : [],
		attemptLimit: maxRuns,
		inputs,
	};
	if (typeof stopped !== 'undefined') report.stopped = stopped;
	if (typeof pin !== 'undefined') report.pin = pin;
	if (typeof pinConflict !== 'undefined') report.pinConflict = pinConflict;
	return report;
}

interface CaseResults {
	readonly compared: Iterable<ComparedCase<ReportCaseInput>>;
	readonly conversations: Iterable<ReportedConversation>;
	/** The Runs of each Case by its ID. */
	readonly runs: ReadonlyMap<string, readonly RunRecord[]>;
	readonly pin: PinComparison | undefined;
}

function reportedCases({ compared, conversations, runs, pin }: CaseResults) {
	const reused = new Map<string, ReportedCase['reuse']>();
	for (const { planned, reuse } of conversations) {
		for (const [id, reason] of reuse) {
			const reasons = reused.getOrInsertComputed(id, () => ({}));
			reasons[planned.condition] = reason;
		}
	}

	const results: ReportedCase[] = [];
	for (const { definition, summary } of compared) {
		const attempts = runs.get(summary.id) ?? [];
		const { limits, requirements } = requirementsOf(definition);
		const enforcement = caseEnforcement(limits, attempts, {
			id: summary.id,
			requirements,
			pin,
		});

		const before = conversationOf<LinkedCase>(definition)
			.slice(0, -1)
			.map(({ id }) => id);
		results.push({ ...summary, before, enforcement, reuse: reused.get(summary.id) ?? {} });
	}

	return results;
}

/** Keep the declaration even if a stop interrupts every Plugin Attempt. */
function requirementsOf(definition: ReportCaseInput) {
	const limits: Limit[] = [];
	const requirements: Requirement[] = [];
	for (const {
		id: grader,
		settings: { reliability, resolution, comparisons },
	} of gradersOf(definition)) {
		if (reliability !== null) limits.push({ grader, ...reliability });
		if (resolution !== null) limits.push({ grader, ...resolution });

		for (const policy of POLICIES) {
			const declaration = comparisons[policy];
			if (declaration !== null) requirements.push({ grader, policy, ...declaration });
		}
	}

	return { limits, requirements };
}
