import {
	CONDITIONS,
	POLICIES,
	REPORT_VERSION,
	type ComparedCaseSummary,
	type CostTotals,
	type HarnessVersions,
	type Mode,
	type PinComparison,
	type PinConflict,
	type PlannedInputs,
	type Report,
	type ReportedCase,
	type ReportedRecording,
	type Requirement,
	type Role,
	type RoleVerdict,
	type RunRecord,
	type Settings,
	type SizedVerdict,
	type Stop,
	type TurnSummary,
	type WaveStop,
} from '@ascendo/reporter';
import { ascending } from 'd3-array';
import type { Writable } from 'type-fest';

import { turnKey, type Case, type Turn } from '#run/discover/index.ts';
import { compareWithPin, type Pin } from '#run/pin/compare/index.ts';
import type { Chain, PlannedTurn } from '#run/plan/index.ts';
import type { Reuse } from '#run/reuse.ts';
import {
	compareCases,
	compareRoles,
	hypothesisOf,
	judgeRoles,
	readTriggers,
	summarizeCases,
	CONFIDENCE,
	type CaseInput,
	POWER,
	TARGET,
} from '#run/score/index.ts';
import { staleRunsOf } from '#run/stale.ts';
import { FIRST_WAVE } from '#run/wave.ts';

import { caseEnforcement, type Limit } from './comparisons.ts';

export type { FinishedRun, InterruptedRun } from '@ascendo/reporter';
export type { Report, ReportedCase, RunRecord };

interface ReportTurn extends PlannedTurn, Pick<Turn, 'id' | 'triggers'> {
	readonly conversation: Pick<Turn['conversation'], 'id'>;
}

interface ReportCaseInput extends CaseInput, Pick<Case, 'graders' | 'judges'> {
	readonly continues?: ReportTurn;
}

interface Reused {
	readonly reuse: Reuse;
}
type OpenedChain = readonly [chain: Pick<Chain<Case>, 'case' | 'condition'>, runs: Reused];

export interface ReportInput {
	/** Every Recording that a Case reached. */
	readonly recordings?: readonly ReportedRecording[];
	readonly id: string;
	readonly suite: string;
	readonly globs: readonly string[];
	readonly startedAt: string;
	readonly mode: Mode;
	readonly settings: Settings;
	readonly versions: HarnessVersions;
	readonly cases: readonly ReportCaseInput[];
	readonly runs: readonly RunRecord[];
	/** Why each chain that the invocation opened reused its sessions or ran them. */
	readonly chains: Iterable<OpenedChain>;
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
	recordings = [],
	id,
	suite,
	globs,
	startedAt,
	mode,
	settings,
	versions,
	cases,
	runs,
	chains,
	waves,
	maxRuns,
	stopped,
	cost,
	inputs: shared,
	pinned,
	pinConflict,
}: ReportInput) {
	// The report lists the runs of each case condition by condition, then attempt by attempt.
	const byCase = Map.groupBy(runs, ({ case: evalCase }) => evalCase);
	const sorted: RunRecord[] = [];
	for (const { id } of cases) {
		const own = byCase.get(id);
		if (typeof own !== 'undefined') sorted.push(...own.sort(byConditionAndAttempt));
	}

	const finished = sorted.filter(run => run.status !== 'interrupted');
	const compared = compareCases(finished, summarizeCases(finished, cases));
	const blocked = new Set<string>();
	for (const { blocked: own } of recordings) for (const id of own) blocked.add(id);

	const nothingRan = typeof stopped !== 'undefined' && runs.length === 0;
	const incomplete = new Set<Role>();
	for (const { id, role } of cases) if (nothingRan || blocked.has(id)) incomplete.add(role);

	const complete = compared.filter(({ role }) => !incomplete.has(role));
	const roots = recordingRoots(cases);
	const { inputs, pin } = compareWithPin({ shared, finished, compared, roots, pinned });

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
		recordings,
		runs: sorted,
		cost,
		cases: reportedCases(compared, chains, byCase, pin, cases),
		turns: summarizeTurns(cases, recordings),
		roles: compareRoles(complete),
		verdicts: judgeRoles(
			complete.map(({ id, role, plugin, baseline }) => ({
				id,
				role,
				subject: plugin.summary,
				reference: baseline.summary,
			})),
			hypothesisOf,
			roots,
		).map(verdict => withWaves(verdict, waves)),
		sizing: { firstWave: FIRST_WAVE, maxRuns, target: TARGET },
		inputs,
	};
	if (typeof stopped !== 'undefined') report.stopped = stopped;
	if (incomplete.size > 0) report.incompleteRoles = incomplete.values().toArray();
	if (typeof pin !== 'undefined') {
		report.pin = {
			...pin,
			baseline: pin.baseline.filter(({ role }) => !incomplete.has(role)),
			plugin: pin.plugin.filter(({ role }) => !incomplete.has(role)),
		};
	}
	if (typeof pinConflict !== 'undefined') report.pinConflict = pinConflict;
	return report;
}

function byConditionAndAttempt(
	{ condition: first, attempt: firstAttempt }: RunRecord,
	{ condition: second, attempt: secondAttempt }: RunRecord,
) {
	const byCondition = CONDITIONS.indexOf(first) - CONDITIONS.indexOf(second);
	return byCondition === 0 ? firstAttempt - secondAttempt : byCondition;
}

/** Each Turn before a selected Case with the Triggers of its Plugin Recordings. */
function summarizeTurns(cases: Iterable<ReportCaseInput>, recordings: Iterable<ReportedRecording>) {
	const members = new Map<ReportTurn, string[]>();
	for (const { id, continues } of cases) {
		for (let turn = continues; typeof turn !== 'undefined'; turn = turn.parent) {
			members.getOrInsertComputed(turn, () => []).push(id);
		}
	}

	const plugin = Iterator.from(recordings).filter(({ condition }) => condition === 'plugin');
	const byTurn = Map.groupBy(plugin, ({ turn }) => turn);
	return members
		.entries()
		.map(([turn, ids]) => {
			const id = turnKey(turn);
			const own = byTurn.get(id) ?? [];
			const summary: Writable<TurnSummary> = {
				id,
				cases: ids,
				recordings: own.length,
				triggers: readTriggers(
					own.map(({ triggers }) => ({ triggers })),
					turn.triggers,
				),
			};
			if (typeof turn.parent !== 'undefined') summary.after = turnKey(turn.parent);
			return summary;
		})
		.toArray()
		.sort(({ id: a }, { id: b }) => ascending(a, b));
}

interface ContinuingCase {
	readonly id: string;
	readonly continues?: PlannedTurn;
}

/** Discovery links each Turn once. Even different branches resume the same first Recording per Condition. */
export function recordingRoots(cases: Iterable<ContinuingCase>) {
	const roots = new Map<string, PlannedTurn>();
	for (const { id, continues } of cases) {
		if (typeof continues === 'undefined') continue;

		let root = continues;
		while (typeof root.parent !== 'undefined') root = root.parent;
		roots.set(id, root);
	}
	return roots;
}

function reportedCases(
	cases: Iterable<ComparedCaseSummary>,
	chains: Iterable<OpenedChain>,
	runs: ReadonlyMap<string, readonly RunRecord[]>,
	pin: PinComparison | undefined,
	definitions: readonly ReportCaseInput[],
) {
	const byId = new Map(definitions.values().map(entry => [entry.id, entry]));
	const byCase = Map.groupBy(
		chains,
		([
			{
				case: { id },
			},
		]) => id,
	);
	const results: ReportedCase[] = [];
	for (const summary of cases) {
		const definition = byId.get(summary.id);
		if (typeof definition === 'undefined') {
			throw new TypeError(`Missing Case definition for \`${summary.id}\`.`);
		}

		const reuses: ReportedCase['reuse'] = {};
		const own = byCase.get(summary.id);
		if (typeof own !== 'undefined') {
			for (const [{ condition }, { reuse }] of own) reuses[condition] = reuse;
		}

		const attempts = runs.get(summary.id) ?? [];
		const { limits, requirements } = requirementsOf(definition);
		const enforcement = caseEnforcement(limits, attempts, {
			id: summary.id,
			requirements,
			pin,
		});

		const result: Writable<ReportedCase> = { ...summary, enforcement, reuse: reuses };
		const { continues } = definition;
		if (typeof continues !== 'undefined') result.after = turnKey(continues);
		results.push(result);
	}

	return results;
}

function requirementsOf(definition: ReportCaseInput) {
	const limits: Limit[] = [];
	const requirements: Requirement[] = [];
	for (const {
		id: grader,
		settings: { reliability, resolution, comparisons },
	} of declarations(definition)) {
		if (reliability !== null) limits.push({ grader, ...reliability });
		if (resolution !== null) limits.push({ grader, ...resolution });

		for (const policy of POLICIES) {
			const declaration = comparisons[policy];
			if (declaration !== null) requirements.push({ grader, policy, ...declaration });
		}
	}

	return { limits, requirements };
}

/** Keep the declaration even if a stop interrupts every Plugin Attempt. */
function* declarations({ graders, judges }: ReportCaseInput) {
	for (const { id, grader } of graders) yield { id, settings: grader };

	for (const { id, frontMatter } of judges) yield { id, settings: frontMatter };
}

function withWaves(verdict: RoleVerdict, waves: ReadonlyMap<Role, WaveStop>) {
	const stop = waves.get(verdict.role);
	return typeof stop === 'undefined'
		? verdict
		: ({ ...verdict, waves: stop } satisfies SizedVerdict);
}
