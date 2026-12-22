import { join } from 'node:path';

import { once, settledValue } from '@ascendo/adapter/settle';
import type { GradeContext } from '@ascendo/core';
import type { JsonValue } from 'type-fest';
import type { z } from 'zod';

import { turnsBefore, type Start } from './chain.ts';
import type { Case, CodeCheck, Rubric, Turn } from './discover/index.ts';
import { filesOf, readEvidence } from './evidence/index.ts';
import {
	castJudge,
	checkGrader,
	databaseEvidence,
	GraderError,
	prepareEvidence,
	Score,
	scrubJudgement,
	scrubScore,
	StoredJudgement,
	tally,
	type GradedRun,
	type PreparedEvidence,
} from './grade/index.ts';
import { nameOf, sessionPathsOf } from './homes.ts';
import type { Invocation } from './invocation.ts';
import { withoutMachine } from './leak.ts';
import { locationsOf, restoringMachine, type PathMap } from './paths/index.ts';
import { votePriority, type Chain, type TurnJob } from './plan/index.ts';
import { voteSteps } from './schedule.ts';
import { readDatabase } from './snapshot.ts';
import { sortVersions } from './stale.ts';
import { Store, type StoredEntry, WITHHELD } from './store.ts';
import { createTrace, suiteCalls } from './trace.ts';

interface GradeJob extends Pick<Chain<Case>, 'voteOrder'> {
	readonly recording?: TurnJob<Turn>;
	readonly gradePriority: number;
	readonly subject: Case | Turn;
}

/** A stored session with what grades it. The caller holds the lock of its chain. */
export interface GradeInput {
	readonly invocation: Invocation;
	readonly job: GradeJob;
	readonly entry: StoredEntry;
	readonly start: Start;
	readonly run: GradedRun;
}

interface GradeTarget extends GradeInput {
	readonly snapshots: { readonly get: (id: string) => Promise<Buffer> };
}

/**
 * The digest of each score that a session of the subject needs. It is null for a `.ts` grader that
 * opts out of the cache. Such a grader runs on every invocation.
 */
export async function neededScores(
	{ codeDigests, judgeDigests }: Pick<Invocation, 'codeDigests' | 'judgeDigests'>,
	subject: Case | Turn,
) {
	const checks = await Promise.all(
		subject.graders.map(async ({ id, grader: { cache } }) =>
			cache ? await codeDigests.checks.get(subject).get(id) : null,
		),
	);
	const votes = subject.judges.map(judge => {
		const { digest } = judgeDigests.get(judge);
		return digest;
	});
	return [...checks, ...votes];
}

/**
 * Whether this machine can score the session. A machine with only the results has no evidence for a
 * new grader. The final workspace also needs the evidence of every turn before the session.
 */
export function canScore(
	{ evidence, scores }: Pick<StoredEntry, 'evidence' | 'scores'>,
	start: Start,
	needed: readonly (string | null)[],
) {
	return (
		needed.every(digest => digest !== null && scores.has(digest)) ||
		(typeof evidence !== 'undefined' &&
			turnsBefore(start).every(({ entry }) => typeof entry.evidence !== 'undefined'))
	);
}

/**
 * Each judge and each `.ts` grader has a score of its own, so that editing one grader or one rubric
 * grades with no other one again.
 */
export async function gradeSession(input: GradeInput) {
	const {
		invocation,
		job: { subject, gradePriority },
		start,
		entry,
	} = input;
	return subject.judges.length > 0 && start.world.length > 0
		? await invocation.databaseGrades.run(gradePriority, invocation.signal, grade)
		: await grade();

	async function grade() {
		const images = new Map<string, Promise<Buffer>>();
		return await evaluate({
			...input,
			snapshots: {
				async get(id) {
					const { directory } = evidenceOf(entry);
					const { databases } = filesOf(directory);
					return await images.getOrInsertComputed(
						id,
						async name => await readDatabase(databases, name),
					);
				},
			},
		});
	}
}

async function evaluate(graded: GradeTarget) {
	const { job, invocation, entry } = graded;
	const { judges, graders } = job.subject;
	await using resources = new AsyncDisposableStack();
	const evidence = once(async () => prepareEvidence(resources, await judgeInputs(graded)));
	// Only a code grader that runs needs databases. They close when every grade settles.
	const context = once(async () => await openContext(graded, resources));

	const [judging, checking] = await Promise.allSettled([
		collectGrades(judges.map(async judge => await judgeSession(graded, evidence, judge))),
		collectGrades(graders.map(async named => await runCheck(named))),
	]);
	const { values: checked, errors: checkErrors } = settledValue(checking);
	const { values: judged, errors: judgeErrors } = settledValue(judging);

	return {
		errors: [...checkErrors, ...judgeErrors],
		graders: [...checked, ...judged.map(({ outcome }) => outcome)],
		judgeSessions: judged.flatMap(({ sessions }) => sessions),
		judgeVersions: sortVersions(new Set(judged.map(({ version }) => version))),
	};

	async function runCheck(named: CodeCheck) {
		const { id, grader } = named;
		if (!grader.cache) {
			const score = await check();
			return { id, ...score, reused: false };
		}

		const digest = await invocation.codeDigests.checks.get(job.subject).get(id);
		const { value, reused } = await readOrFill(
			graded,
			{ digest, schema: Score, scrub: scrubScore },
			check,
		);
		return { id, ...value, reused };

		async function check() {
			return await checkGrader(graded.run, await context(), named);
		}
	}

	async function judgeInputs({ start, snapshots }: GradeTarget) {
		const { directory, ddl } = evidenceOf(entry);
		const { sandbox, finals } = invocation;
		// The votes hold on every machine. A judge thus reads the placeholders.
		const [{ trace }, databases, workspace] = await Promise.all([
			readSession(graded, text => text),
			databaseEvidence({
				ddl,
				world: start.world,
				snapshots,
				credentials: [sandbox.sessions.credential, sandbox.judges.credential],
			}),
			finals.open(entry, start, resources),
		]);
		return {
			directory,
			workspace,
			target: judgePathsOf(invocation, entry),
			databases,
			trace,
		};
	}
}

async function openContext(graded: GradeTarget, disposables: AsyncDisposableStack) {
	const { invocation, snapshots, entry, start } = graded;
	const { runtime, servers: suite, restore, finals } = invocation;
	const { changes } = evidenceOf(entry);
	const [{ trace, servers }, root] = await Promise.all([
		readSession(graded, restore),
		finals.open(entry, start, disposables),
	]);
	const images = await Promise.all(
		servers.map(async id => [id, await snapshots.get(id)] as const),
	);
	const databases = images.map(([id, snapshot]) => {
		const digested = suite.get(id);
		if (typeof digested === 'undefined') {
			throw new TypeError(`The trace names unknown server \`${id}\`.`);
		}

		const { handle } = digested.server.database.open(disposables, snapshot, 'read-only');
		return [id, handle] as const;
	});

	return {
		runtime,
		trace,
		workspace: { root, changes },
		db: Object.fromEntries(databases),
	} satisfies GradeContext;
}

/** Keep each Grader failure. Cancellation and infrastructure failures propagate. */
async function collectGrades<T>(tasks: Promise<T>[]) {
	const values: T[] = [];
	const errors: GraderError[] = [];
	for (const result of await Promise.allSettled(tasks)) {
		if (result.status === 'fulfilled') {
			values.push(result.value);
		} else {
			const error: unknown = result.reason;
			if (!(error instanceof GraderError)) throw error;
			errors.push(error);
		}
	}
	return { values, errors };
}

async function judgeSession(
	graded: GradeTarget,
	evidence: () => Promise<PreparedEvidence>,
	judge: Rubric,
) {
	const { invocation, job, entry } = graded;
	const { ballot, digest } = invocation.judgeDigests.get(judge);

	const {
		value: { verdicts, sessions, version },
		reused,
	} = await readOrFill(
		graded,
		{ digest, schema: StoredJudgement, scrub: scrubJudgement },
		async () => {
			const { scheduler, versions, sandbox, signal, store } = invocation;
			const { paths, schemaPrompt } = await evidence();
			const steps = voteSteps(ballot.votes, job.voteOrder);
			const cast = await castJudge(
				graded.run,
				{
					voteOrder: job.voteOrder,
					slot: async (remaining, vote) =>
						await scheduler.run(
							typeof job.recording === 'undefined'
								? remaining
								: votePriority(job.recording, { steps, remaining }),
							signal,
							vote,
						),
					paths,
					schemaPrompt,
					sandbox,
					signal,
				},
				judge.id,
				{ ...ballot, logs: join(store.logsOf(entry.chain, entry.id), 'votes', digest) },
			);
			return { version: versions.judge, ...cast };
		},
	);

	return {
		outcome: { id: judge.id, score: tally(verdicts), votes: verdicts, reused },
		sessions,
		version,
	};
}

async function readOrFill<Value extends JsonValue>(
	{ invocation: { store, directory, sandbox, judges, machine: own, names }, entry }: GradeTarget,
	{ digest, schema, scrub }: ScoreEntry<Value>,
	fill: () => Promise<Value>,
) {
	// The votes can come from another harness than the session.
	const { spell } = sandbox.judges;
	const machine = { ...own, spell };
	const restore = restoringMachine(machine);
	const stored = await Store.readScore(entry, digest, schema, restore);
	if (typeof stored !== 'undefined') return { value: stored, reused: true };

	const { cwd, home, state } = judgePathsOf({ judges }, entry);
	const locations = locationsOf({ invocation: directory, cwd, home, state }, [], spell);
	// A rationale can name the workspace of the grader, the directory of a vote, or the user.
	const value = scrub(await fill(), text => withoutMachine(text, locations, machine, names));
	const full = `${JSON.stringify(value)}\n`;
	const shared = `${JSON.stringify(scrub(value, () => WITHHELD))}\n`;
	await store.writeScore(entry, digest, { shared, full });
	const restored: unknown = JSON.parse(restore(full));
	return { value: schema.parse(restored), reused: false };
}

async function readSession(
	{ invocation: { servers: suite }, entry }: GradeTarget,
	restore: PathMap,
) {
	const { directory } = evidenceOf(entry);
	const { messages, main, calls, skills, activity, dispatches } = await readEvidence(
		directory,
		restore,
	);
	return {
		servers: Object.keys(calls),
		trace: createTrace({
			activity,
			main,
			dispatches,
			messages,
			calls: suiteCalls(
				suite.values().map(({ server }) => server),
				calls,
			),
			skills,
		}),
	};
}

/** The votes on one session share these directories. */
function judgePathsOf({ judges }: Pick<Invocation, 'judges'>, { id }: Pick<StoredEntry, 'id'>) {
	return sessionPathsOf(join(judges, nameOf(id)), '+run');
}

function evidenceOf({ id, evidence }: StoredEntry) {
	if (typeof evidence === 'undefined') {
		throw new TypeError(`Session \`${id}\` has no evidence on this machine.`);
	}
	return evidence;
}

interface ScoreEntry<Value> {
	readonly digest: string;
	readonly schema: z.ZodType<Value>;
	/** Applies the map to each text that a grader or a model wrote. */
	readonly scrub: (value: Value, map: PathMap) => Value;
}
