import {
	POLICIES,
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
	type Role,
	type RoleVerdict,
	type RunRecord,
	type Settings,
	type SizedVerdict,
	type Stop,
	type WaveStop,
} from '@ascendo/reporter';
import type { Writable } from 'type-fest';

import { conversationOf, gradersOf, type Case, type CaseGraders } from '#run/discover/index.ts';
import { compareWithPin, type Pin } from '#run/pin/compare/index.ts';
import type { PlannedConversation } from '#run/plan/index.ts';
import type { Reuse } from '#run/reuse.ts';
import {
	compareCases,
	compareRoles,
	hypothesisOf,
	judgeRoles,
	CONFIDENCE,
	type CaseInput,
	type ComparedCase,
	POWER,
	TARGET,
} from '#run/score/index.ts';
import { staleRunsOf } from '#run/stale.ts';
import { FIRST_WAVE } from '#run/wave.ts';

import { caseEnforcement, type Limit } from './comparisons.ts';

export type { FinishedRun, InterruptedRun } from '@ascendo/reporter';
export type { Report, ReportedCase, RunRecord };

interface LinkedCase extends Pick<Case, 'id'> {
	readonly after?: LinkedCase | undefined;
}

interface ReportCaseInput extends CaseInput, CaseGraders, LinkedCase {}

interface ReportedConversation {
	readonly planned: Pick<PlannedConversation, 'case' | 'condition'>;
	/** Absent when a stop came before the first Wave. */
	readonly opened: { readonly reuse: Reuse } | undefined;
}

export interface ReportInput {
	readonly id: string;
	readonly suite: string;
	readonly globs: readonly string[];
	readonly startedAt: string;
	readonly mode: Mode;
	readonly settings: Settings;
	readonly versions: HarnessVersions;
	readonly cases: readonly ReportCaseInput[];
	/** The Runs of each Case are ordered by Condition and then by Attempt. */
	readonly runs: readonly RunRecord[];
	/** Why each conversation reused its sessions or ran them. */
	readonly conversations: Iterable<ReportedConversation>;
	/** How the waves of each role stopped. */
	readonly waves: ReadonlyMap<Role, WaveStop>;
	readonly maxRuns: number;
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
	waves,
	maxRuns,
	stopped,
	cost,
	inputs: shared,
	pinned,
	pinConflict,
}: ReportInput) {
	const byCase = Map.groupBy(runs, ({ case: evalCase }) => evalCase);
	const sorted: RunRecord[] = [];
	for (const { id } of cases) {
		const own = byCase.get(id);
		if (typeof own !== 'undefined') sorted.push(...own);
	}

	const finished = sorted.filter(run => run.status !== 'interrupted');
	const compared = compareCases(finished, cases);
	const summaries = compared.map(({ summary }) => summary);
	const nothingRan = typeof stopped !== 'undefined' && runs.length === 0;
	// Without any Run, a Verdict would describe nothing.
	const judged = nothingRan ? [] : summaries;
	const { inputs, pin } = compareWithPin({ shared, finished, summaries, pinned });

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
		power: POWER,
		runs: sorted,
		cost,
		cases: reportedCases({ compared, conversations, runs: byCase, pin }),
		roles: compareRoles(judged),
		verdicts: judgeRoles(
			judged.map(({ id, role, plugin, baseline }) => ({
				id,
				role,
				subject: plugin.summary,
				reference: baseline.summary,
			})),
			hypothesisOf,
		).map(verdict => withWaves(verdict, waves)),
		sizing: { firstWave: FIRST_WAVE, maxRuns, target: TARGET },
		inputs,
	};
	if (typeof stopped !== 'undefined') report.stopped = stopped;
	if (typeof pin !== 'undefined') {
		report.pin = nothingRan ? { ...pin, baseline: [], plugin: [] } : pin;
	}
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
	const byCase = Map.groupBy(conversations, ({ planned }) => planned.case.id);
	const results: ReportedCase[] = [];
	for (const { definition, summary } of compared) {
		const reuses: ReportedCase['reuse'] = {};
		const own = byCase.get(summary.id);
		if (typeof own !== 'undefined') {
			for (const { planned, opened } of own) {
				if (typeof opened !== 'undefined') reuses[planned.condition] = opened.reuse;
			}
		}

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
		results.push({ ...summary, before, enforcement, reuse: reuses });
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

function withWaves(verdict: RoleVerdict, waves: ReadonlyMap<Role, WaveStop>) {
	const stop = waves.get(verdict.role);
	return typeof stop === 'undefined'
		? verdict
		: ({ ...verdict, waves: stop } satisfies SizedVerdict);
}
