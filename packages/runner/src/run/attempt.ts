import { relative } from 'node:path';

import { toPosix } from '@ascendo/adapter/paths';
import type { InterruptedRun, RunRecord } from '@ascendo/reporter';
import type { Writable } from 'type-fest';

import { captureSession, UnusableStartError } from './capture.ts';
import { ChainRuns, type OpenedChain } from './chain-runs.ts';
import { caseChainKey, turnsBefore, type Start } from './chain.ts';
import { turnKey, type Case } from './discover/index.ts';
import { caseGrades } from './grade/index.ts';
import { canScore, gradeSession, neededScores } from './grading.ts';
import { attemptPaths } from './homes.ts';
import type { Invocation } from './invocation.ts';
import { namedTriggers } from './invoked.ts';
import { lockChain } from './lock/index.ts';
import type { Chain } from './plan/index.ts';
import { turnWarningsOf, type FinishedRun } from './report.ts';
import { unionOf } from './reuse.ts';
import { scheduleAttempts } from './schedule.ts';
import { scoreRun } from './score/index.ts';
import { statusOf } from './session.ts';
import { isStale, versionsOn, type RunVersions } from './stale.ts';
import type { StoredEntry } from './store.ts';
import type { Turns } from './turns/index.ts';

/** What the chains of one harness share while its waves run. */
export interface Running {
	readonly invocation: Invocation;
	/** The recordings that the cases continue. */
	readonly turns: Turns;
	/** The sessions of each chain across waves. */
	readonly opened: Map<Chain<Case>, ChainRuns>;
}

/** What a wave asks of every chain of a role. */
interface ChainWave {
	/** The runs of each case in each condition, those of earlier waves included. */
	readonly runs: number;
	readonly failure: AbortController;
	readonly onPlanned: (count: number) => void;
	readonly onFinished: (run: RunRecord) => void;
}

/**
 * Brings a chain to the runs of the wave and returns the record of each. It is null when an
 * assertion blocks the case.
 */
export async function runChain(running: Running, job: Chain<Case>, wave: ChainWave) {
	return await pursueRuns(running, job, wave, {
		unusable: null,
		last: running.opened.get(job) ?? null,
	});
}

/** What the last try of a wave left to the next one. */
interface Pursuit {
	/** The start that the chain must leave. It is null on the first try. */
	readonly unusable: UnusableStartError | null;
	/** The runs below the last recording. They count until the next one has a record. */
	readonly last: ChainRuns | null;
}

/** An unusable start moves the chain to another recording. Any other error stops the harness. */
async function pursueRuns(
	running: Running,
	job: Chain<Case>,
	wave: ChainWave,
	{ unusable, last }: Pursuit,
): Promise<RunRecord[] | null> {
	const { invocation, turns, opened } = running;
	try {
		if (unusable !== null) await turns.moveOn(job, unusable);
		return await runFromStart(running, job, wave);
	} catch (error) {
		const own = opened.get(job);
		const reported = countedRuns(own);

		if (error instanceof UnusableStartError) {
			// Every run of the old recording counted as finished. The new one runs them all again.
			wave.onPlanned(reported);
			opened.delete(job);
			return await pursueRuns(running, job, wave, { unusable: error, last: own ?? last });
		}

		if (!invocation.signal.aborted) wave.failure.abort(error);
		for (let attempt = reported + 1; attempt <= wave.runs; ++attempt) {
			wave.onFinished(interruptedRun(job, attempt));
		}

		if (reported === 0 && last !== null) opened.set(job, last);
		return await stoppedRuns(job, wave.runs, opened.get(job));
	}
}

/**
 * Holds the lock of the chain until its sessions and grades are stored. Another invocation then
 * reuses them.
 */
async function runFromStart(running: Running, job: Chain<Case>, wave: ChainWave) {
	const { invocation, turns } = running;
	// A recording can run a turn first. The chain lock must wait for it.
	const { start, unscored } = await turns.startOf(job, wave.runs);
	if (start.kind === 'blocked') return null;

	const key = caseChainKey(invocation, job, start);
	using _ = await lockChain(invocation.store.lockOf(key), invocation.signal);
	const runs = await openChain(running, job, { start, key, unscored });
	return await fillChain(running, job, runs, wave);
}

/** A stop ends only the runs without a record. */
async function stoppedRuns(job: Chain<Case>, count: number, runs?: ChainRuns) {
	const finished: RunRecord[] = [];
	if (typeof runs !== 'undefined') {
		for (const { id } of runs.entries) {
			const record = runs.records.get(id);
			if (finished.length === count || typeof record === 'undefined') continue;

			// oxlint-disable-next-line no-await-in-loop -- the records settled or fail with the stop
			const [result] = await Promise.allSettled([record]);
			if (result.status === 'fulfilled') {
				finished.push({ ...result.value, attempt: finished.length + 1 });
			}
		}
	}

	for (let attempt = finished.length + 1; attempt <= count; ++attempt) {
		finished.push(interruptedRun(job, attempt));
	}
	return finished;
}

/** Each run counted as finished once it had a record. */
function countedRuns(runs?: ChainRuns) {
	return typeof runs === 'undefined' ? 0 : runs.records.size;
}

interface ChainStart {
	readonly start: Start;
	readonly key: string;
	/** The sessions below another recording hold. This machine cannot score them. */
	readonly unscored: boolean;
}

/** Reads the chain. The first read of a refreshed condition deletes what it holds. */
async function openChain(
	{ invocation, opened }: Running,
	job: Chain<Case>,
	{ start, key, unscored }: ChainStart,
) {
	const { store, refreshConditions, digests } = invocation;
	const needed = await neededScores(invocation, job.case);
	const last = opened.get(job);
	const stored = await store.load(key);
	if (typeof last !== 'undefined') {
		const runs = last.reread({ stored, usable });
		opened.set(job, runs);
		return runs;
	}

	const chain: Writable<OpenedChain> = { start, key, stored, usable, digests };
	if (refreshConditions.includes(job.condition)) {
		chain.stored = await store.prune(key, stored, () => false);
		chain.emptied = { type: 'forced' };
	} else if (unscored) {
		chain.emptied = { type: 'unscored' };
	}

	const runs = new ChainRuns(chain);
	opened.set(job, runs);
	return runs;

	function usable(entry: StoredEntry) {
		return canScore(entry, start, needed);
	}
}

/** A start that no session can continue fails the chain with an `UnusableStartError`. */
async function fillChain(
	running: Running,
	job: Chain<Case>,
	runs: ChainRuns,
	wave: ChainWave,
): Promise<RunRecord[]> {
	const { invocation, turns } = running;
	const { scheduler, signal, agents } = invocation;
	const { start, key, records } = runs;
	const kept = runs.entries.slice(0, wave.runs);
	const slots = await scheduleAttempts<StoredEntry, RunRecord>(
		{ first: 1, last: wave.runs },
		invocation.runs,
		{
			cached: new Map(kept.map((entry, index) => [index + 1, entry])),
			async run(attempt, remaining) {
				const open = await turns.openStart(start);
				if (open === null) throw unusableStart(start);

				return await scheduler.run(remaining + job.judgeSteps, signal, async () => {
					const entry = await captureSession(invocation, {
						chain: key,
						kind: 'agent',
						condition: job.condition,
						start: open,
						prompt: job.case.prompt,
						overrides: job.case.overrides,
						plugins: job.case.plugins,
						paths: attemptPaths(agents, key, { attempt, runs: invocation.runs }),
					});
					runs.add(entry);
					return entry;
				});
			},
			async grade(attempt, entry) {
				const record = await recordOf(entry, attempt);
				// An older session can have dropped out before this one.
				return record.attempt === attempt ? record : { ...record, attempt };
			},
			interrupt(attempt, error) {
				if (error instanceof UnusableStartError) throw error;
				if (!signal.aborted) wave.failure.abort(error);
				return interruptedRun(job, attempt);
			},
			onFinished(run) {
				if (run.status === 'interrupted') wave.onFinished(run);
			},
		},
	);
	const interrupted = slots.some(({ status }) => status === 'interrupted');
	if (interrupted || kept.length === wave.runs) return slots;

	// A new session read an edited file that the older sessions had skipped.
	const missing = wave.runs - runs.entries.length;
	if (missing > 0) wave.onPlanned(missing);
	return await fillChain(running, job, runs, wave);

	async function recordOf(entry: StoredEntry, attempt: number) {
		return await records.getOrInsertComputed(entry.id, async () => {
			const reused = !runs.owns(entry);
			const run = await finishRun(invocation, job, { entry, start, attempt, reused });
			wave.onFinished(run);
			return run;
		});
	}
}

function unusableStart(start: Start) {
	return start.kind === 'turn'
		? new UnusableStartError(start, false)
		: new TypeError('A start without a turn is always usable.');
}

function interruptedRun({ case: { id }, condition }: Chain<Case>, attempt: number) {
	return { case: id, condition, attempt, status: 'interrupted' } satisfies InterruptedRun;
}

interface CountedSession {
	readonly entry: StoredEntry;
	readonly start: Start;
	readonly attempt: number;
	readonly reused: boolean;
}

async function finishRun(
	invocation: Invocation,
	{ case: evalCase, condition, judgeSteps, voteOrder }: Chain<Case>,
	{ entry, start, attempt, reused }: CountedSession,
) {
	const {
		graders: results,
		errors,
		judgeSessions,
		judgeVersions,
	} = await gradeSession({
		invocation,
		job: { subject: evalCase, gradePriority: judgeSteps, voteOrder },
		entry,
		start,
		run: { case: evalCase.id, condition, attempt },
	});

	const [error, ...others] = errors;
	if (typeof error !== 'undefined') {
		throw others.length === 0
			? error
			: new AggregateError(errors, `${errors.length} Graders of one Run failed.`);
	}

	const { session, versions: ran, platform, triggers } = entry.session;
	const graders = caseGrades(evalCase, results);
	const { score, passed } = scoreRun(graders);
	const versions = { run: versionsOn(ran, platform), judge: judgeVersions } satisfies RunVersions;

	const run: Writable<FinishedRun> = {
		case: evalCase.id,
		condition,
		attempt,
		status: statusOf(session.errors),
		reused,
		versions,
		stale: isStale(versions, invocation.versions),
		score,
		passed,
		triggers: namedTriggers(
			triggers,
			evalCase.triggers,
			invocation.settings.run.harness,
			invocation.plugins,
		),
		graders,
		session,
		...seenWithTurns(entry, start),
		judgeSessions,
		directory: toPosix(relative(invocation.root, entry.directory)),
	};
	if (typeof entry.evidence !== 'undefined') run.changes = entry.evidence.changes;
	return run;
}

/**
 * What the session observed, together with what the turns that it continues observed. These turns
 * put their reads into the context of the session, so that a pin depends on them too. Each warning
 * of a turn names the turn. Its call is not in the transcript of the run.
 */
function seenWithTurns({ session }: StoredEntry, start: Start) {
	const turns = turnsBefore(start)
		.map(({ job, entry }) => ({ turn: turnKey(job.turn), session: entry.session }))
		.toArray();
	return {
		observed: unionOf([session.observed, ...turns.map(({ session }) => session.observed)]),
		pessimized: turnWarningsOf(
			session.pessimized,
			turns.map(({ turn, session: { pessimized } }) => ({ turn, warnings: pessimized })),
		),
		disclosed: turnWarningsOf(
			session.disclosed,
			turns.map(({ turn, session: { disclosed } }) => ({ turn, warnings: disclosed })),
		),
	};
}
