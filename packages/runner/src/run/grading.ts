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
	SCORE,
	scrubJudgement,
	scrubScore,
	StoredJudgement,
	tally,
	type GradedRun,
	type PreparedEvidence,
} from './grade/index.ts';
import { nameOf, sessionPathsOf } from './homes.ts';
import type { Invocation } from './invocation.ts';
import { restoring, Redaction } from './leak.ts';
import { locationsOf, type PathMap } from './paths/index.ts';
import { votePriority, type Chain, type TurnJob } from './plan/index.ts';
import { voteSteps } from './schedule.ts';
import { readDatabase } from './snapshot.ts';
import { sortVersions } from './stale.ts';
import { Store, type StoredEntry, WITHHELD } from './store.ts';
import { createTrace } from './trace/index.ts';
import { workspaceOf } from './workspace.ts';

interface GradeJob<Subject extends Case | Turn> extends Pick<Chain<Case>, 'voteOrder'> {
	readonly recording?: TurnJob<Turn>;
	readonly gradePriority: number;
	readonly subject: Subject;
}

/** A stored session with what grades it. The caller holds the lock of its chain. */
interface GradeInput<Subject extends Case | Turn> {
	readonly invocation: Invocation;
	readonly job: GradeJob<Subject>;
	readonly entry: StoredEntry;
	readonly start: Start;
	readonly run: GradedRun;
}

interface GradeTarget<Subject extends Case | Turn = Case | Turn> extends GradeInput<Subject> {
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
 * Each judge and each `.ts` grader has a score of its own so that editing one grader or one
 * rubric grades with no other one again.
 */
export async function gradeSession<Subject extends Case | Turn>(input: GradeInput<Subject>) {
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
					return await images.getOrInsertComputed(id, readDatabase.bind(null, databases));
				},
			},
		});
	}
}

async function evaluate<Subject extends Case | Turn>(graded: GradeTarget<Subject>) {
	const { job, invocation, entry } = graded;
	const { judges, graders } = job.subject;
	await using resources = new AsyncDisposableStack();
	const session = once(readSession.bind(null, resources, graded));
	const evidence = once(async () => prepareEvidence(resources, await judgeInputs(graded)));
	// Only a code grader that runs needs databases. They close when every grade settles.
	const context = once(openContext.bind(null, resources, graded, session));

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
		judgeVersions: sortVersions(new Set(judged.values().map(({ version }) => version))),
	};

	async function runCheck(named: CodeCheck) {
		const { id, grader } = named;
		const settings: Subject['graders'][number]['grader'] = grader;
		if (!grader.cache) {
			const score = await check();
			return { kind: 'check' as const, id, settings, ...score, reused: false };
		}

		const digest = await invocation.codeDigests.checks.get(job.subject).get(id);
		const { value, reused } = await readOrFill(
			graded,
			{ digest, schema: SCORE, scrub: scrubScore },
			check,
		);
		return { kind: 'check' as const, id, settings, ...value, reused };

		async function check() {
			return await checkGrader(graded.run, await context(), named);
		}
	}

	async function judgeInputs({ start, snapshots }: GradeTarget) {
		const { directory, ddl } = evidenceOf(entry);
		const [shared, databases] = await Promise.allSettled([
			session(),
			databaseEvidence({
				ddl,
				world: start.world,
				snapshots,
			}),
		]);
		const { input, workspace } = settledValue(shared);
		return {
			directory,
			workspace,
			restore: invocation.restore,
			target: judgePathsOf(invocation, entry),
			databases: settledValue(databases),
			session: input,
		};
	}
}

async function openContext(
	disposables: AsyncDisposableStack,
	{ invocation: { runtime, servers: suite, finals }, snapshots, entry, start }: GradeTarget,
	session: () => Promise<GradedSession>,
) {
	const { changes } = evidenceOf(entry);
	const [shared, origin] = await Promise.allSettled([session(), finals.startOf(start)]);
	const { input, workspace, servers } = settledValue(shared);
	const from = settledValue(origin);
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
		trace: createTrace(input),
		workspace: workspaceOf(start, workspace, changes, from),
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

async function judgeSession<Subject extends Case | Turn>(
	graded: GradeTarget<Subject>,
	evidence: () => Promise<PreparedEvidence>,
	judge: Rubric,
) {
	const { invocation, job, entry } = graded;
	const { ballot, digest } = invocation.judgeDigests.get(judge);
	const settings: Subject['judges'][number]['frontMatter'] = judge.frontMatter;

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
				{ ...ballot, logs: join(store.logsOf(entry.chain, entry.id), '+votes', digest) },
			);
			return { version: versions.judge, ...cast };
		},
	);

	return {
		outcome: {
			kind: 'judge' as const,
			id: judge.id,
			settings,
			score: tally(verdicts),
			votes: verdicts,
			reused,
		},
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
	const restore = restoring(machine, names);
	const stored = await Store.readScore(entry, digest, schema, restore);
	if (typeof stored !== 'undefined') return { value: stored, reused: true };

	const { cwd, home, state } = judgePathsOf({ judges }, entry);
	const locations = locationsOf({ invocation: directory, cwd, home, state }, [], spell);
	// A rationale can name the workspace of the grader, the directory of a vote, or the user.
	const { scrub: hide } = new Redaction(locations, machine, names);
	const value = scrub(await fill(), hide);
	const full = `${JSON.stringify(value)}\n`;
	const shared = `${JSON.stringify(scrub(value, () => WITHHELD))}\n`;
	await store.writeScore(entry, digest, { shared, full });
	const restored: unknown = JSON.parse(restore(full));
	return { value: schema.parse(restored), reused: false };
}

type GradedSession = Awaited<ReturnType<typeof readSession>>;

/** Both kinds of Grader read the same Session. Only a Code Grader needs a Trace. */
async function readSession(
	resources: AsyncDisposableStack,
	{ invocation: { restore, finals }, entry, start }: GradeTarget,
) {
	const { directory } = evidenceOf(entry);
	const [evidence, workspace] = await Promise.allSettled([
		readEvidence(directory, restore),
		finals.open(resources, start, entry),
	]);
	const { servers, ...input } = settledValue(evidence);
	return { servers, input, workspace: settledValue(workspace) };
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
