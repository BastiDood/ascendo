import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { Writable } from 'type-fest';

import { reportsDirectory } from '#artifacts.ts';
import type { WorkspaceChange } from '#contract/grade.ts';

import { CONDITIONS, type Condition } from './condition.ts';
import type { ChosenGeneration, ObservedDigests } from './generation.ts';
import type { GradedRun, JudgeSession } from './grade/index.ts';
import type { CostTotals } from './ledger.ts';
import type { Mode } from './mode.ts';
import type {
	Cause,
	CausedPessimization,
	Pessimization,
	PessimizationReason,
	UncausedPessimization,
} from './observe/index.ts';
import {
	casesOf,
	comparePin,
	observationsOf,
	type Pin,
	type PinComparison,
	type PinInputs,
	type PlannedInputs,
} from './pin/index.ts';
import type { Role } from './role.ts';
import {
	compareCases,
	compareRoles,
	hypothesisOf,
	judgeRoles,
	summarizeCases,
	CONFIDENCE,
	type ComparedRoleSummary,
	type ScoredRun,
	type RoleVerdict,
	type CaseInput,
	type ComparedCaseSummary,
	POWER,
	TARGET,
	type SizingReason,
} from './score/index.ts';
import type { SessionDescription } from './session.ts';
import type { Settings } from './settings.ts';
import {
	staleRunsOf,
	VersionCollector,
	type HarnessVersions,
	type RunVersions,
	type StaleRuns,
} from './stale.ts';
import type { Stop } from './stop.ts';
import type { ChainGeneration } from './store.ts';
import { REPORT_VERSION } from './version.ts';
import { FIRST_WAVE } from './wave.ts';

/**
 * The next invocation repeats only what the stop cut off. A session that had not finished runs again.
 * A stored session is only graded again. A plugin generation with fewer completed attempts than the
 * first wave is the exception. The generation lookup skips such a generation. The chain then runs the
 * first wave again in a new generation.
 */
export interface InterruptedRun extends GradedRun {
	readonly status: 'interrupted';
}

/** An errored session is graded like a completed one. Only a completed run counts. Only a completed session is reused. */
export interface FinishedRun extends GradedRun, ScoredRun {
	/** The session came from the store. */
	readonly reused: boolean;
	/** The harness versions that made the run. */
	readonly versions: RunVersions;
	/** Whether one of `versions` is not the current one. */
	readonly stale: boolean;
	readonly passed: boolean;
	readonly changes: readonly WorkspaceChange[];
	readonly session: SessionDescription;
	/** What the session observed of its plugins, which a pin holds. */
	readonly observed: ObservedDigests;
	/** Each plugin that the session or a recorded turn that it continues observed whole. */
	readonly pessimized: readonly RunPessimization[];
	readonly judgeSessions: readonly JudgeSession[];
	/** The stored attempt, relative to the project root. */
	readonly directory: string;
}

export type RunRecord = InterruptedRun | FinishedRun;

/** The session of a pessimization of a run. */
export interface PessimizationTurn {
	/** The recorded turn whose session observed the plugin whole, as `<conversation>/<turn>`. Absent for the session of the run. */
	readonly turn?: string;
}

interface UncausedRunPessimization extends UncausedPessimization, PessimizationTurn {}

interface CausedRunPessimization extends CausedPessimization, PessimizationTurn {}

export type RunPessimization = UncausedRunPessimization | CausedRunPessimization;

/** The pessimizations of a recorded turn, named by the turn. */
export interface TurnPessimizations {
	readonly turn: string;
	readonly pessimized: readonly Pessimization[];
}

/**
 * The pessimizations of a run. The turns come nearest first in the order that the walk up the
 * parents of a turn finds them. The run lists them in the order of the conversation. Its own session
 * comes last.
 */
export function pessimizationsOf(
	own: readonly Pessimization[],
	turns: readonly TurnPessimizations[],
) {
	const all: RunPessimization[] = [];
	for (const { turn, pessimized } of turns.toReversed()) {
		for (const pessimization of pessimized) all.push({ ...pessimization, turn });
	}
	all.push(...own);
	return all;
}

/** A warning of a run: a session observed a plugin whole for one reason. */
export interface PessimizationWarning extends PessimizationTurn {
	readonly plugin: string;
	readonly reason: PessimizationReason;
	/** Each call and each line of an output that caused it. It is empty for a reason that neither causes. */
	readonly causes: Cause[];
}

/** One warning for each plugin and reason of each session of a run. Each warning lists its causes in their order. */
export function pessimizationWarnings(pessimized: readonly RunPessimization[]) {
	const warnings = new Map<string, PessimizationWarning>();
	for (const pessimization of pessimized) {
		const { turn, plugin, reason } = pessimization;
		const { causes } = warnings.getOrInsertComputed([turn, plugin, reason].join('\n'), () =>
			typeof turn === 'undefined'
				? { plugin, reason, causes: [] }
				: { turn, plugin, reason, causes: [] },
		);
		if ('cause' in pessimization) causes.push(pessimization.cause);
	}
	return warnings.values();
}

/** How many runs the waves of a role planned and why they stopped. */
export interface WaveStop {
	/** The planned runs of each case in each condition, also the ones that errored. */
	readonly runs: number;
	readonly reason: SizingReason;
}

/** A verdict of `full` and the stop of the waves of its role. */
export interface SizedVerdict extends RoleVerdict {
	/** Absent when the harness stopped before the decision of the role. */
	readonly waves?: WaveStop;
}

/** The rule that sized the waves. */
export interface Sizing {
	readonly firstWave: number;
	/** `lite` caps it at `firstWave`. */
	readonly maxRuns: number;
	/** A role stops once it detects an effect of this size with the `power` of the report. */
	readonly target: number;
}

export interface ReportedCase extends ComparedCaseSummary {
	/** The generation of each condition; absent for a condition that a stop cut off before its lookup. */
	readonly generations: Partial<Record<Condition, ChosenGeneration>>;
}

export interface Report {
	readonly version: typeof REPORT_VERSION;
	/** Only a `full` report can be pinned. */
	readonly mode: Mode;
	/** The end of the report file name, which `asc pin` takes. */
	readonly id: string;
	readonly suite: string;
	/** The globs that selected the cases; empty when every case of the suite ran. */
	readonly globs: readonly string[];
	readonly startedAt: string;
	readonly settings: Settings;
	/** The current harness versions. */
	readonly versions: HarnessVersions;
	/** The conditions with stale runs; empty when the current versions made every run. */
	readonly stale: readonly StaleRuns[];
	/** The confidence of every interval of the report. */
	readonly confidence: number;
	/** The power at which every `detectable` of the report is computed. */
	readonly power: number;
	readonly stopped?: Stop;
	readonly runs: readonly RunRecord[];
	/** Every session that this invocation ran, also the ones of stopped runs and failed votes. */
	readonly cost: CostTotals;
	/** In code unit order of their IDs. */
	readonly cases: readonly ReportedCase[];
	/** Both conditions of each role that has a case. */
	readonly roles: readonly ComparedRoleSummary[];
	/** One verdict for each role that has a case. */
	readonly verdicts: readonly SizedVerdict[];
	readonly sizing: Sizing;
	/** What a pin of this report compares besides the scores. */
	readonly inputs: PinInputs;
	/** Both conditions against the pin; absent without a pin. */
	readonly pin?: PinComparison;
}

export interface ReportInput {
	readonly id: string;
	readonly suite: string;
	readonly globs: readonly string[];
	readonly startedAt: string;
	readonly mode: Mode;
	readonly settings: Settings;
	readonly versions: HarnessVersions;
	readonly cases: readonly CaseInput[];
	readonly runs: readonly RunRecord[];
	/** The generation of each chain that the invocation looked up. */
	readonly generations: Iterable<ChainGeneration>;
	/** How the waves of each role stopped. */
	readonly waves: ReadonlyMap<Role, WaveStop>;
	readonly maxRuns: number;
	readonly stopped: Stop | undefined;
	readonly cost: CostTotals;
	/** What the invocation compares with the pin; the runs give the versions. */
	readonly inputs: PlannedInputs;
	/** Absent without a pin. */
	readonly pinned: Pin | undefined;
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
	generations,
	waves,
	maxRuns,
	stopped,
	cost,
	inputs: shared,
	pinned,
}: ReportInput) {
	// The report lists the runs of each case condition by condition, then attempt by attempt.
	const byCase = Map.groupBy(runs, ({ case: evalCase }) => evalCase);
	const sorted: RunRecord[] = [];
	for (const { id: caseId } of cases) {
		const own = byCase.get(caseId);
		if (typeof own !== 'undefined') sorted.push(...own.sort(byConditionAndAttempt));
	}

	const finished = sorted.filter(run => run.status !== 'interrupted');
	const compared = compareCases(summarizeCases(cases, finished), finished);
	const inputs = {
		...shared,
		versions: versionsOf(finished),
		observed: observationsOf(shared, finished),
	} satisfies PinInputs;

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
		cases: withGenerations(compared, generations),
		roles: compareRoles(compared),
		verdicts: judgeRoles(
			compared.map(({ id: caseId, role, plugin, baseline }) => ({
				id: caseId,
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
	if (typeof pinned !== 'undefined') {
		report.pin = comparePin(pinned, inputs, casesOf(compared, inputs.definitions));
	}
	return report;
}

/** The harness versions behind the completed runs of each condition, which a pin holds. */
function versionsOf(runs: Iterable<FinishedRun>) {
	const collectors = { baseline: new VersionCollector(), plugin: new VersionCollector() };
	for (const { status, condition, versions } of runs) {
		if (status === 'completed') collectors[condition].add(versions);
	}
	return {
		baseline: collectors.baseline.collect(),
		plugin: collectors.plugin.collect(),
	};
}

function withGenerations(
	cases: readonly ComparedCaseSummary[],
	generations: Iterable<ChainGeneration>,
) {
	const byCase = Map.groupBy(generations, ({ case: id }) => id);
	return cases.map(summary => withGeneration(summary, byCase.get(summary.id) ?? []));
}

function withGeneration(summary: ComparedCaseSummary, generations: readonly ChainGeneration[]) {
	const own = generations.map(
		({ condition, generation, reuse }) =>
			[condition, { number: generation.number, reuse } satisfies ChosenGeneration] as const,
	);
	return { ...summary, generations: Object.fromEntries(own) } satisfies ReportedCase;
}

function withWaves(verdict: RoleVerdict, waves: ReadonlyMap<Role, WaveStop>) {
	const stop = waves.get(verdict.role);
	return typeof stop === 'undefined'
		? verdict
		: ({ ...verdict, waves: stop } satisfies SizedVerdict);
}

function byConditionAndAttempt(
	{ condition: first, attempt: firstAttempt }: RunRecord,
	{ condition: second, attempt: secondAttempt }: RunRecord,
) {
	const byCondition = CONDITIONS.indexOf(first) - CONDITIONS.indexOf(second);
	return byCondition === 0 ? firstAttempt - secondAttempt : byCondition;
}

/** Why a run observed a plugin whole. Every reporter shows this text. Each reporter adds the causes themselves. */
export function pessimizationText({ plugin, reason }: PessimizationWarning) {
	return `${reasonText(plugin, reason)} Any edit of ${plugin} now invalidates this case.`;
}

function reasonText(plugin: string, reason: PessimizationReason) {
	switch (reason) {
		case 'unmapped':
			return `The harness cannot tell whether the session loaded a unit of ${plugin}.`;
		case 'unexplained':
			return `The harness cannot tell which files of ${plugin} a tool call or its output names.`;
		case 'file':
			return `A tool call or its output names a plugin file that is not Markdown. Such a file can run code that reads ${plugin}.`;
		case 'executes':
			return `The session observed a unit that runs code. That code can read ${plugin}.`;
		case 'opaque':
			return 'The harness could not account for every tool call of the session.';
	}
}

/** The ID keeps two invocations that start in the same second apart. The mode lets `asc pin` skip `lite` reports unread. */
export async function writeReport(root: string, harness: string, report: Report) {
	const directory = join(reportsDirectory(root), harness);
	await mkdir(directory, { recursive: true });

	// Windows forbids `:` in file names.
	const file = join(
		directory,
		`${report.startedAt.replaceAll(':', '')}-${report.mode}-${report.id}.json`,
	);
	await writeFile(file, `${JSON.stringify(report, null, '\t')}\n`, { flag: 'wx' });

	return file;
}
