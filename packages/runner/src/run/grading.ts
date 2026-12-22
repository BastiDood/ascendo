import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { once, settledValue } from '@ascendo/adapter/settle';
import type { GradeContext } from '@ascendo/core';
import type { JsonValue } from 'type-fest';

import type { Case, CodeCheck, Rubric, Turn } from './discover/index.ts';
import { readEvidence } from './evidence.ts';
import { readStored, readUnless, replaceDirectory } from './files.ts';
import {
	GraderError,
	castJudge,
	databaseEvidence,
	checkGrader,
	tally,
	prepareEvidence,
	type PreparedEvidence,
	type GradedRun,
} from './grade/index.ts';
import { locationsOf, replaceLocations, restoreMachine, type PathMap } from './history/index.ts';
import { nameOf, sessionPathsOf } from './homes.ts';
import type { Invocation } from './invocation.ts';
import { votePriority, type Chain, type TurnJob } from './plan/index.ts';
import { voteSteps } from './schedule.ts';
import { readDatabase } from './snapshot.ts';
import { sortVersions } from './stale.ts';
import { Store, type Entry, type StoredSession } from './store.ts';
import { createTrace, suiteCalls } from './trace.ts';

interface GradeJob extends Pick<Chain<Case>, 'voteOrder'> {
	readonly recording?: TurnJob<Turn>;
	readonly gradePriority: number;
	readonly subject: Case | Turn;
}

interface GradeInput {
	readonly invocation: Invocation;
	readonly job: GradeJob;
	readonly directory: string;
	readonly key: string;
	readonly run: GradedRun;
	readonly fresh: boolean;
	readonly world: Case['world'];
	readonly ddl: StoredSession['ddl'];
}
interface GradeTarget extends GradeInput {
	readonly snapshots: { readonly get: (id: string) => Promise<Buffer> };
}
/**
 * Each judge and each `.ts` grader with `cache` keeps its own cache entry, so that editing one
 * grader or one rubric grades with no other one again.
 */
export async function gradeSession(input: GradeInput, changes: StoredSession['changes']) {
	const {
		invocation,
		job: { subject, gradePriority },
		world,
		directory,
	} = input;
	return subject.judges.length > 0 && world.length > 0
		? await invocation.databaseGrades.run(gradePriority, invocation.signal, grade)
		: await grade();

	async function grade() {
		const images = new Map<string, Promise<Buffer>>();
		return await evaluate(
			{
				...input,
				snapshots: {
					get: async id =>
						await images.getOrInsertComputed(
							id,
							async name => await readDatabase(directory, name),
						),
				},
			},
			changes,
		);
	}
}

async function evaluate(graded: GradeTarget, changes: StoredSession['changes']) {
	const { job, invocation, directory, key } = graded;
	const session = once(async () => await readSession(graded, invocation.restore));
	const inputs = job.subject.judges.length === 0 ? null : await prepare();
	const [judging, checking] = await Promise.allSettled([
		judgeAll(),
		checkAttempt(graded, session, changes),
	]);
	const { values: checked, errors: checkErrors } = settledValue(checking);
	const { values: judged, errors: judgeErrors } = settledValue(judging);
	const judgeVersions = new Set<string>();
	for (const { version } of judged) judgeVersions.add(version);

	return {
		errors: [...checkErrors, ...judgeErrors],
		graders: [...checked, ...judged.map(({ outcome }) => outcome)],
		judgeSessions: judged.flatMap(({ sessions }) => sessions),
		judgeVersions: sortVersions(judgeVersions),
	};

	async function prepare() {
		// The key of a Judge must be the same on every machine. It thus reads the placeholders.
		const { trace, digest } = await readSession(graded, text => text);
		const { sandbox } = invocation;
		const databases = await databaseEvidence({
			ddl: graded.ddl,
			world: graded.world,
			snapshots: graded.snapshots,
			credentials: [sandbox.sessions.credential, sandbox.judges.credential],
		});

		return {
			...Store.evidence(directory),
			target: judgePathsOf(invocation, key, graded.run),
			session: key,
			databases,
			trace,
			digest,
		};
	}

	async function judgeAll() {
		if (inputs === null) return { values: [], errors: [] };

		await using directories = new AsyncDisposableStack();
		const evidence = prepareEvidence(directories, inputs);
		return await collectGrades(
			job.subject.judges.map(async judge => await judgeAttempt(graded, evidence, judge)),
		);
	}
}

type GradingSession = Awaited<ReturnType<typeof readSession>>;

async function readSession(
	{ invocation: { servers: suite }, directory }: GradeTarget,
	restore: PathMap,
) {
	const [messages, { main, calls, skills, activity, dispatches, digest }] = await Promise.all([
		Store.readMessages(directory, restore),
		readEvidence(directory, restore),
	]);
	return {
		servers: Object.keys(calls),
		digest,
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

/** Only a code Grader that runs needs databases. Close them when all checks settle. */
async function checkAttempt(
	graded: GradeTarget,
	session: () => Promise<GradingSession>,
	changes: StoredSession['changes'],
) {
	await using databases = new AsyncDisposableStack();
	const context = once(
		async () => await openContext(graded, databases, await session(), changes),
	);
	return await collectGrades(graded.job.subject.graders.map(runCheck));
	async function runCheck(named: CodeCheck) {
		const { value, cached } = named.grader.cache
			? await readOrFill(graded, await gradeEntry(graded, named.id), check)
			: { value: await check(), cached: false };
		return { id: named.id, ...value, reused: cached };

		async function check() {
			return await checkGrader(graded.run, await context(), named);
		}
	}
}

async function openContext(
	{ invocation: { runtime, servers: suite }, snapshots: images, directory }: GradeTarget,
	disposables: AsyncDisposableStack,
	{ trace, servers }: GradingSession,
	changes: StoredSession['changes'],
) {
	const snapshots = await Promise.all(
		servers.map(async id => [id, await images.get(id)] as const),
	);
	const databases = snapshots.map(([id, snapshot]) => {
		const digested = suite.get(id);
		if (typeof digested === 'undefined') {
			throw new TypeError(`The trace names unknown server \`${id}\`.`);
		}

		const { handle } = digested.server.database.open(disposables, snapshot, 'read-only');
		return [id, handle] as const;
	});

	const { workspace } = Store.evidence(directory);
	return {
		runtime,
		trace,
		workspace: { root: workspace, changes },
		db: Object.fromEntries(databases),
	} satisfies GradeContext;
}

async function gradeEntry(
	{ invocation: { codeDigests }, job, directory, key }: GradeTarget,
	id: string,
) {
	const { keys } = await codeDigests.checks.get(job.subject).get(id);
	return Store.grade(directory, keys.get(key));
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

async function judgeAttempt(graded: GradeTarget, evidence: PreparedEvidence, judge: Rubric) {
	const { invocation, job, directory } = graded;
	const { store, judgeDigests } = invocation;
	const { ballot, keys } = judgeDigests.get(judge);
	const entry = Store.judgement(directory, keys.get(evidence.key));

	const {
		value: { verdicts, sessions, version },
		cached,
	} = await readOrFill(graded, entry, async () => {
		const { scheduler, versions, sandbox, signal } = invocation;
		const steps = voteSteps(ballot.votes, job.voteOrder);
		const { verdicts, sessions } = await castJudge(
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
				paths: evidence.paths,
				schemaPrompt: evidence.schemaPrompt,
				sandbox,
				signal,
			},
			judge.id,
			{ ...ballot, logs: store.logsOf(entry.directory) },
		);
		return { version: versions.judge, verdicts, sessions };
	});

	return {
		outcome: {
			id: judge.id,
			score: tally(verdicts),
			votes: verdicts,
			reused: cached,
		},
		sessions,
		version,
	};
}

/** A fresh session has no stored step, so that every step fills its entry. */
async function readOrFill<Value extends JsonValue>(
	{ fresh, invocation, key, run }: Pick<GradeTarget, 'fresh' | 'invocation' | 'key' | 'run'>,
	{ directory, file, schema }: Entry<Value>,
	fill: () => Promise<Value>,
) {
	// The Votes can come from another Harness than the session.
	const machine = { ...invocation.machine, spell: invocation.sandbox.judges.spell };
	const cached = await readUnless(
		fresh,
		async () => await readStored(join(directory, file), schema, restore),
	);
	if (typeof cached !== 'undefined') return { value: cached, cached: true };

	const value = await replaceDirectory(invocation.store.staging, directory, async staging => {
		// A rationale can name the workspace copy of the Grader or the directory of a Vote.
		const text = replaceLocations(
			`${JSON.stringify(await fill())}\n`,
			gradingLocations(invocation, key, run),
			machine,
		);
		await writeFile(join(staging, file), text);
		return schema.parse(JSON.parse(restore(text)));
	});
	return { value, cached: false };

	function restore(text: string) {
		return restoreMachine(text, machine);
	}
}

function gradingLocations(invocation: Invocation, key: string, run: GradedRun) {
	const { directory, sandbox } = invocation;
	const { cwd, home, state } = judgePathsOf(invocation, key, run);
	return locationsOf({ invocation: directory, cwd, home, state }, [], sandbox.judges.spell);
}

/** The Votes of one Attempt share these directories. */
function judgePathsOf({ judges }: Pick<Invocation, 'judges'>, key: string, { attempt }: GradedRun) {
	return sessionPathsOf(join(judges, `${nameOf(key)}-${attempt}`), '+run');
}
