import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { Writable } from 'type-fest';

import { reportsDirectory } from '#artifacts.ts';
import type { FailureRate, WorkspaceChange } from '#contract/grade.ts';

import {
	POLICIES,
	compareRequirements,
	type ComparisonDecision,
	type Requirement,
} from './comparisons.ts';
import { CONDITIONS, type Condition } from './condition.ts';
import type { Case } from './discover/index.ts';
import type { ChosenGeneration, ObservedDigests } from './generation.ts';
import type { GradedRun, JudgeSession } from './grade/index.ts';
import type { CostTotals } from './ledger.ts';
import type { Mode } from './mode.ts';
import type {
	Cause,
	CausedPessimization,
	Disclosure,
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
import type { PlannedTurn } from './plan/index.ts';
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
	type WaveStop,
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
	/** Each mention of declared scripts in the session or in a recorded turn that it continues. */
	readonly disclosed: readonly RunDisclosure[];
	readonly judgeSessions: readonly JudgeSession[];
	/** The stored attempt, relative to the project root. */
	readonly directory: string;
}

export type RunRecord = InterruptedRun | FinishedRun;

/** The session of a pessimization or a disclosure of a run. */
export interface WarningTurn {
	/** The recorded turn of the session, as `<conversation>/<turn>`. Absent for the session of the run. */
	readonly turn?: string;
}

interface UncausedRunPessimization extends UncausedPessimization, WarningTurn {}

interface CausedRunPessimization extends CausedPessimization, WarningTurn {}

export type RunPessimization = UncausedRunPessimization | CausedRunPessimization;

export interface RunDisclosure extends Disclosure, WarningTurn {}

/** The pessimizations or the disclosures of a recorded turn, named by the turn. */
export interface TurnWarnings<T> {
	readonly turn: string;
	readonly warnings: readonly T[];
}

/**
 * The pessimizations or the disclosures of a run. The turns come nearest first in the order that the
 * walk up the parents of a turn finds them. The run lists them in the order of the conversation. Its
 * own session comes last.
 */
export function turnWarningsOf<T extends Pessimization | Disclosure>(
	own: readonly T[],
	turns: readonly TurnWarnings<T>[],
) {
	const all: (T & WarningTurn)[] = [];
	for (const { turn, warnings } of turns.toReversed()) {
		for (const warning of warnings) all.push({ ...warning, turn });
	}
	all.push(...own);
	return all;
}

/** A warning of one session of a run about one plugin. */
export interface Warning extends WarningTurn {
	readonly plugin: string;
	/** Each call and each line of an output that caused it. It is empty for a reason that neither causes. */
	readonly causes: Cause[];
}

/** A warning of a run: a session observed a plugin whole for one reason. */
export interface PessimizationWarning extends Warning {
	readonly reason: PessimizationReason;
}

/** One warning for each plugin and reason of each session of a run. Each warning lists its causes in their order. */
export function pessimizationWarnings(pessimized: readonly RunPessimization[]) {
	const warnings = new Map<string, PessimizationWarning>();
	for (const pessimization of pessimized) {
		const { turn, plugin, reason } = pessimization;
		const { causes } = warnings.getOrInsertComputed([turn, plugin, reason].join('\0'), () =>
			typeof turn === 'undefined'
				? { plugin, reason, causes: [] }
				: { turn, plugin, reason, causes: [] },
		);
		if ('cause' in pessimization) causes.push(pessimization.cause);
	}
	return warnings.values();
}

/** A warning of a run: a session named scripts that `dangerouslyDeclaredReads` declares. The reuse trusts the declaration. */
export interface DisclosureWarning extends Warning {
	readonly files: readonly string[];
}

/** One warning for each plugin and set of scripts of each session of a run. Each warning lists its causes in their order. */
export function disclosureWarnings(disclosed: readonly RunDisclosure[]) {
	const warnings = new Map<string, DisclosureWarning>();
	for (const { turn, plugin, files, cause } of disclosed) {
		const { causes } = warnings.getOrInsertComputed([turn, plugin, ...files].join('\0'), () =>
			typeof turn === 'undefined'
				? { plugin, files, causes: [] }
				: { turn, plugin, files, causes: [] },
		);
		causes.push(cause);
	}
	return warnings.values();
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

export const DECISIONS = ['passed', 'failed', 'unresolved'] as const;
export type Decision = (typeof DECISIONS)[number];

interface Declaration {
	readonly grader: string;
	readonly source: string;
}

interface Limit extends Declaration {
	readonly maxFailureRate: FailureRate | null;
}

interface Enforcement extends Readonly<Record<Decision, readonly Finding[]>> {
	readonly cleared: readonly Declaration[];
	readonly comparisons?: readonly ComparisonDecision[];
}

export interface ReportedCase extends ComparedCaseSummary {
	readonly enforcement: Enforcement;
	/** The generation of each condition; absent for a condition that a stop cut off before its lookup. */
	readonly generations: Partial<Record<Condition, ChosenGeneration>>;
}

export interface Finding extends Declaration {
	readonly runs: number;
	readonly maxFailureRate: FailureRate;
	readonly misses: readonly number[];
	readonly incomplete: readonly number[];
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
	/** The conditions with Version Mismatches; empty when the current versions made every run. */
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

interface ReportCaseInput extends CaseInput, Pick<Case, 'graders' | 'judges'> {
	readonly continues?: PlannedTurn;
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
	const roots = recordingRoots(cases);
	const inputs = {
		...shared,
		versions: versionsOf(finished),
		observed: observationsOf(shared, finished),
	} satisfies PinInputs;

	let pin: PinComparison | undefined;
	if (typeof pinned !== 'undefined') {
		pin = comparePin(pinned, inputs, casesOf(compared, inputs.definitions), roots);
	}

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
		cases: reportedCases(compared, generations, byCase, cases, pin),
		roles: compareRoles(compared),
		verdicts: judgeRoles(
			compared.map(({ id: caseId, role, plugin, baseline }) => ({
				id: caseId,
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
	if (typeof pin !== 'undefined') report.pin = pin;
	return report;
}

function byConditionAndAttempt(
	{ condition: first, attempt: firstAttempt }: RunRecord,
	{ condition: second, attempt: secondAttempt }: RunRecord,
) {
	const byCondition = CONDITIONS.indexOf(first) - CONDITIONS.indexOf(second);
	return byCondition === 0 ? firstAttempt - secondAttempt : byCondition;
}

/** Discovery links each Turn once. Even different branches resume the same first Recording per Condition. */
export function recordingRoots(cases: Iterable<Pick<ReportCaseInput, 'id' | 'continues'>>) {
	const roots = new Map<string, PlannedTurn>();
	for (const { id, continues } of cases) {
		if (typeof continues === 'undefined') continue;
		let root = continues;
		while (typeof root.parent !== 'undefined') root = root.parent;
		roots.set(id, root);
	}
	return roots;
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

function reportedCases(
	cases: readonly ComparedCaseSummary[],
	generations: Iterable<ChainGeneration>,
	runs: ReadonlyMap<string, readonly RunRecord[]>,
	definitions: readonly ReportCaseInput[],
	pin: PinComparison | undefined,
) {
	const byId = new Map(definitions.values().map(entry => [entry.id, entry]));
	const byCase = Map.groupBy(generations, ({ case: id }) => id);
	const results: ReportedCase[] = [];

	for (const summary of cases) {
		const definition = byId.get(summary.id);
		if (typeof definition === 'undefined') {
			throw new TypeError(`Missing Case definition for ${summary.id}.`);
		}

		const chosen: ReportedCase['generations'] = {};
		const own = byCase.get(summary.id);
		if (typeof own !== 'undefined') {
			for (const { condition, generation, reuse } of own) {
				chosen[condition] = { number: generation.number, reuse };
			}
		}

		const attempts = runs.get(summary.id) ?? [];
		const { limits, requirements } = requirementsOf(definition);
		const enforcement: Writable<Enforcement> = caseEnforcement(limits, attempts);
		if (requirements.length > 0) {
			enforcement.comparisons = compareRequirements(requirements, summary, attempts, pin);
		}

		results.push({
			...summary,
			enforcement,
			generations: chosen,
		});
	}

	return results;
}

function requirementsOf(definition: ReportCaseInput) {
	const limits: Limit[] = [];
	const requirements: Requirement[] = [];

	for (const {
		id: grader,
		settings: { limitSource, maxFailureRate, comparisons },
	} of declarations(definition)) {
		if (limitSource !== null) limits.push({ grader, source: limitSource, maxFailureRate });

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

/** Judge each allowance once after the last Wave. Every planned Plugin Attempt has one slot. */
export function caseEnforcement(
	limits: Iterable<Limit>,
	runs: Iterable<InterruptedRun | EnforcementRun>,
) {
	const cleared: Declaration[] = [];
	const samples = new Map<
		string,
		{ source: string; maxFailureRate: FailureRate; misses: number[]; incomplete: number[] }
	>();

	for (const { grader, source, maxFailureRate } of limits) {
		if (maxFailureRate === null) cleared.push({ grader, source });
		else samples.set(grader, { source, maxFailureRate, misses: [], incomplete: [] });
	}

	if (samples.size === 0) return { passed: [], failed: [], unresolved: [], cleared };

	let planned = 0;
	for (const run of runs) {
		if (run.condition !== 'plugin') continue;
		++planned;

		const { attempt, status } = run;
		if (status === 'interrupted') {
			for (const { incomplete } of samples.values()) incomplete.push(attempt);
			continue;
		}

		for (const { id, score } of run.graders) {
			const sample = samples.get(id);
			if (typeof sample === 'undefined') continue;

			if (score < 1) sample.misses.push(attempt);
			else if (status === 'errored') sample.incomplete.push(attempt);
		}
	}

	if (planned === 0) throw new TypeError('Missing First Wave Plugin Attempts.');

	const passed: Finding[] = [];
	const failed: Finding[] = [];
	const unresolved: Finding[] = [];

	for (const [grader, { source, maxFailureRate, misses, incomplete }] of samples) {
		const { failures, per } = maxFailureRate;
		const result = { grader, source, maxFailureRate, runs: planned, misses, incomplete };

		// Even if every unknown outcome passes, a known excess still blocks.
		if (BigInt(misses.length) * BigInt(per) > BigInt(planned) * BigInt(failures)) {
			failed.push(result);
		} else if (incomplete.length > 0) {
			unresolved.push(result);
		} else {
			passed.push(result);
		}
	}

	return { passed, failed, unresolved, cleared };
}

function withWaves(verdict: RoleVerdict, waves: ReadonlyMap<Role, WaveStop>) {
	const stop = waves.get(verdict.role);
	return typeof stop === 'undefined'
		? verdict
		: ({ ...verdict, waves: stop } satisfies SizedVerdict);
}

interface EnforcementRun extends GradedRun, Pick<ScoredRun, 'status' | 'graders'> {}

/** Why a run observed a plugin whole. Every reporter shows this text. Each reporter adds the causes themselves. */
export function pessimizationText({ plugin, reason }: PessimizationWarning) {
	return `${reasonText(plugin, reason)} Any edit of \`${plugin}\` now invalidates this case.`;
}

function reasonText(plugin: string, reason: PessimizationReason) {
	switch (reason) {
		case 'unmapped':
			return `The harness cannot tell whether the session loaded an excerpt of \`${plugin}\`.`;
		case 'unexplained':
			return `The harness cannot tell which files of \`${plugin}\` the prompt, a tool call, or a tool output names.`;
		case 'file':
			return `The prompt, a tool call, or a tool output names a plugin file that is not Markdown. Such a file can run code that reads \`${plugin}\`.`;
		case 'executes':
			return `The session observed an excerpt that runs code. That code can read \`${plugin}\`.`;
		case 'opaque':
			return 'The harness could not account for every tool call of the session.';
	}
}

/**
 * An excerpt as a report shows it: `<plugin>:<path>`. The part of a split file follows in parentheses.
 * `<plugin>:*` stands for the whole plugin. It stays as it is.
 */
export function excerptLabel(id: string) {
	const plugin = id.slice(0, id.indexOf(':'));
	const key = id.slice(plugin.length + 1);
	const end = key.indexOf(':');
	if (end === -1) return id;

	const part = key.slice(0, end);
	const path = key.slice(end + 1);
	return part === 'file' ? `${plugin}:${path}` : `${plugin}:${path} (${part})`;
}

const AND = new Intl.ListFormat('en', { type: 'conjunction' });

/** Why a run trusted `dangerouslyDeclaredReads`. Every reporter shows this text. Each reporter adds the causes themselves. */
export function disclosureText({ plugin, files }: DisclosureWarning) {
	const scripts = files.length === 1 ? 'this script' : 'these scripts';
	return `The prompt, a tool call, or a tool output named ${AND.format(files.map(file => `\`${file}\``))} of \`${plugin}\`. The reuse of this case trusts that \`dangerouslyDeclaredReads\` lists every file that ${scripts} can read. An edit of a file that the declaration misses can cause Ascendo to reuse outdated evidence.`;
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
