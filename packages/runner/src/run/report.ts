import type { FailureRate } from '@ascendo/core';
import {
	CONDITIONS,
	POLICIES,
	REPORT_VERSION,
	type ComparedCaseSummary,
	type CostTotals,
	type Declaration,
	type Disclosure,
	type Enforcement,
	type Finding,
	type HarnessVersions,
	type InterruptedRun,
	type Mode,
	type Pessimization,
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
	type WarningTurn,
	type WaveStop,
} from '@ascendo/reporter';
import type { Writable } from 'type-fest';

import { compareRequirements } from './comparisons.ts';
import type { Case } from './discover/index.ts';
import type { GradedRun } from './grade/index.ts';
import { compareWithPin, type Pin } from './pin/compare/index.ts';
import type { PlannedTurn } from './plan/index.ts';
import type { RecordingAssertion } from './recording/index.ts';
import {
	compareCases,
	compareRoles,
	hypothesisOf,
	judgeRoles,
	summarizeCases,
	CONFIDENCE,
	type ScoredRun,
	type CaseInput,
	POWER,
	TARGET,
} from './score/index.ts';
import { staleRunsOf } from './stale.ts';
import type { ChainGeneration } from './store.ts';
import { FIRST_WAVE } from './wave.ts';

export type {
	FinishedRun,
	InterruptedRun,
	Report,
	ReportedCase,
	RunRecord,
} from '@ascendo/reporter';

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

interface Limit extends Declaration {
	readonly maxFailureRate: FailureRate | null;
}

interface ReportCaseInput extends CaseInput, Pick<Case, 'graders' | 'judges'> {
	readonly continues?: PlannedTurn;
}

export interface ReportInput {
	readonly assertions?: Report['turnAssertions'];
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
	readonly stopped?: Stop | undefined;
	readonly cost: CostTotals;
	/** What the invocation compares with the pin; the runs give the versions. */
	readonly inputs: PlannedInputs;
	/** Absent without a pin. */
	readonly pinned?: Pin | undefined;
	readonly pinConflict?: PinConflict | undefined;
}

export function buildReport({
	assertions = [],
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
	const compared = compareCases(summarizeCases(cases, finished), finished);
	const blocked = new Set(assertions.flatMap(({ blocked }) => blocked));
	const incomplete = new Set(
		cases
			.filter(
				({ id }) =>
					(typeof stopped !== 'undefined' && runs.length === 0) || blocked.has(id),
			)
			.map(({ role }) => role),
	);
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
		runs: sorted,
		cost,
		cases: reportedCases(compared, generations, byCase, cases, pin),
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
	if (assertions.length > 0) {
		report.turnAssertions = assertions
			.map(({ turn, condition, generation, checks, blocked }) => ({
				turn,
				condition,
				generation,
				checks,
				blocked: blocked.toSorted(),
			}))
			.sort(({ turn: a, condition: x }, { turn: b, condition: y }) =>
				a === b ? x.localeCompare(y) : a.localeCompare(b),
			);
	}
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
			throw new TypeError(`Missing Case definition for \`${summary.id}\`.`);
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

/** Attribute a failure only to Cases whose planned ancestry contains this exact job. */
export function summarizeAssertions<Job>(
	checked: ReadonlyMap<Job, RecordingAssertion>,
	dependents: ReadonlyMap<Job, readonly string[]>,
) {
	return checked
		.entries()
		.map(([job, { valid, turn, condition, generation, checks }]) => {
			const cases = dependents.get(job);
			if (typeof cases === 'undefined') {
				throw new TypeError('Missing Recording dependencies.');
			}
			return { turn, condition, generation, checks, blocked: valid ? [] : [...cases] };
		})
		.toArray();
}
