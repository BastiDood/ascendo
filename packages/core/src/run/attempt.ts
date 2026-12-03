import { join, relative } from 'node:path';

import type { JsonValue } from 'type-fest';

import { toPosix } from '#posix.ts';

import { skillsOf, triggersOf } from './agent/invoked.ts';
import { restoreDatabase } from './database.ts';
import { digestValue } from './digest/index.ts';
import type { Judge, Case } from './discover/index.ts';
import { readJson, readUnless, replaceDirectory, writeJson } from './files.ts';
import {
	castJudge,
	checkGraders,
	judgeOutcome,
	resolveJudge,
	SharedEvidence,
	SYSTEM_PROMPT,
	type GradedRun,
} from './grade/index.ts';
import { locationsOf, type Spell } from './history/index.ts';
import { nameOf, sessionPathsOf, type SessionPaths } from './homes.ts';
import type { Invocation } from './invocation.ts';
import { launch, ownOverrides, sessionKey, startOf, type Launched, type Start } from './launch.ts';
import type { AttemptJob, Chain } from './plan/index.ts';
import type { FinishedRun } from './report.ts';
import { scoreRun } from './score/index.ts';
import { statusOf } from './session.ts';
import { settleAll, settledValue } from './settle.ts';
import { isStale, sortVersions, type RunVersions } from './stale.ts';
import { Calls, writeSession, type Entry, type StoredSession } from './store.ts';
import { createTranscript } from './transcript.ts';

/** What one attempt shares between its grading steps. */
interface Graded {
	readonly invocation: Invocation;
	readonly job: AttemptJob<Case>;
	readonly key: string;
	readonly run: GradedRun;
	/** The session ran now, so that its directory holds no grade yet. */
	readonly fresh: boolean;
}

export async function runAttempt(invocation: Invocation, job: AttemptJob<Case>) {
	const { store, root, force } = invocation;
	const { case: evalCase, condition, attempt } = job;
	const { start, key } = await openChain(invocation, job);

	const cachedSession = await readUnless(
		force,
		async () => await store.readCompletedSession(key, attempt),
	);
	const {
		session,
		versions: ran,
		triggers,
		changes,
	} = cachedSession ??
	(await invocation.homes.run(
		key,
		async paths =>
			await invocation.scheduler.run(
				job.priority,
				async () => await runAttemptSession(invocation, job, { key, start, paths }),
			),
	));

	const graded: Graded = {
		invocation,
		job,
		key,
		run: { case: evalCase.id, condition, attempt },
		fresh: typeof cachedSession === 'undefined',
	};
	const { graders, judgeSessions, judgeVersions, cached } = await gradeAttempt(graded, changes);

	const { score, passed } = scoreRun(graders);
	const status = statusOf(session.errors);
	const versions = { run: ran, judge: judgeVersions } satisfies RunVersions;

	return {
		case: evalCase.id,
		condition,
		attempt,
		status,
		reused: reusedOf({ fresh: graded.fresh, cached }),
		versions,
		stale: isStale(versions, invocation.versions),
		score,
		passed,
		triggers,
		graders,
		changes,
		session,
		judgeSessions,
		directory: toPosix(relative(root, store.attemptDirectory(key, attempt))),
	} satisfies FinishedRun;
}

/** The start that the sessions of a chain share, and their session key. */
export async function openChain(
	invocation: Invocation,
	{ case: evalCase, condition, turn }: Chain<Case>,
) {
	const { id, prompt, overrides, plugins } = evalCase;
	const start = await startOf(invocation, evalCase, turn);
	const key = sessionKey(
		invocation,
		condition,
		{ digest: start.digest, plugins },
		{
			case: id,
			prompt,
			overrides: ownOverrides(overrides, invocation.settings.run.harness),
		},
	);
	return { start, key };
}

/** Whether the session and the grades came from the store. */
interface Reuse {
	readonly fresh: boolean;
	readonly cached: boolean;
}

function reusedOf({ fresh, cached }: Reuse) {
	if (fresh) return 'none';
	return cached ? 'grade' : 'session';
}

/** Where the session of an attempt runs: its session key, its start, and its home. */
interface AttemptSession {
	readonly key: string;
	readonly start: Start;
	readonly paths: SessionPaths;
}

async function runAttemptSession(
	invocation: Invocation,
	{ case: evalCase, condition, attempt }: AttemptJob<Case>,
	{ key, start, paths }: AttemptSession,
) {
	const directory = invocation.store.attemptDirectory(key, attempt);
	const raw = invocation.store.rawLogOf(directory);
	return await replaceDirectory(directory, async staging => {
		await using launched = await launch(invocation, {
			condition,
			start,
			kind: 'agent',
			prompt: evalCase.prompt,
			overrides: evalCase.overrides,
			raw,
			paths,
			plugins: evalCase.plugins,
		});
		return await storeSession({ staging, spell: invocation.sandbox.sessions.spell }, launched);
	});
}

interface SessionTarget {
	readonly staging: string;
	readonly spell: Spell;
}

async function storeSession(
	{ staging, spell }: SessionTarget,
	{ home, cwd, worlds, versions, plugins, agent: { outcome, session, changes, calls } }: Launched,
) {
	const stored = {
		versions,
		session,
		triggers: triggersOf(
			outcome.invoked,
			plugins.map(({ name }) => name),
		),
		changes,
	} satisfies StoredSession;
	await writeSession(staging, {
		messages: outcome.messages,
		workspace: cwd,
		worlds,
		stored,
		locations: locationsOf({ cwd, home }, plugins, spell),
		trace: {
			skills: skillsOf(outcome.invoked),
			// Graders read the calls as JSON, the same as in a later invocation that reuses them.
			calls: Calls.parse(calls),
			servers: worlds.map(({ id }) => id),
		},
	});

	return stored;
}

/**
 * The `.ts` graders and each judge keep their own cache entry, so that editing one grader or one
 * rubric votes no other judge again.
 */
async function gradeAttempt(graded: Graded, changes: StoredSession['changes']) {
	const { invocation, job, key } = graded;
	await using evidence = new SharedEvidence(
		invocation.store.evidence(key, job.attempt),
		sessionPathsOf(join(invocation.judges, `${nameOf(key)}-${job.attempt}`), 'run'),
	);
	const [checking, judging] = await Promise.allSettled([
		checkAttempt(graded, changes),
		settleAll(job.case.judges.map(async judge => await judgeAttempt(graded, judge, evidence))),
	]);

	const {
		value: { graders },
		cached,
	} = settledValue(checking);
	const judged = settledValue(judging);

	const judgeVersions = new Set<string>();
	for (const { version } of judged) judgeVersions.add(version);

	return {
		graders: [...graders, ...judged.map(({ outcome }) => outcome)],
		judgeSessions: judged.flatMap(({ sessions }) => sessions),
		judgeVersions: sortVersions(judgeVersions),
		cached: cached && judged.every(({ cached }) => cached),
	};
}

async function checkAttempt(graded: Graded, changes: StoredSession['changes']) {
	const { invocation, job, key } = graded;
	const { store, graderDigests } = invocation;
	const gradeKey = digestValue({ session: key, graders: await graderDigests.get(job.case) });

	return await readOrFill(graded, store.grade(key, job.attempt, gradeKey), async () => ({
		graders: await checkSession(graded, changes),
	}));
}

/** The databases close when the `.ts` graders settle, before any vote waits for a slot. */
async function checkSession(
	{ invocation: { store, database }, job, key, run }: Graded,
	changes: StoredSession['changes'],
) {
	const [messages, { servers, calls, skills }] = await Promise.all([
		store.readMessages(key, job.attempt),
		store.readTrace(key, job.attempt),
	]);
	const snapshots = await store.readDatabases(key, job.attempt, servers);

	await using disposables = new AsyncDisposableStack();
	const byId = new Map(job.case.world.map(({ server }) => [server.id, server]));
	const databases = snapshots.map(([id, snapshot]) => {
		const server = byId.get(id);
		if (typeof server === 'undefined') {
			throw new TypeError(`The trace names unknown server ${id}.`);
		}

		const { client, handle } = disposables.use(restoreDatabase(snapshot, server, database));
		// A write would change what the next grader sees.
		client.exec('PRAGMA query_only = ON');
		return [id, handle] as const;
	});

	const { workspace } = store.evidence(key, job.attempt);
	const ctx = {
		transcript: createTranscript({ messages, calls, skills }),
		workspace: { root: workspace, changes },
		db: Object.fromEntries(databases),
	};

	return await checkGraders(job.case.graders, ctx, run);
}

async function judgeAttempt(graded: Graded, judge: Judge, evidence: SharedEvidence) {
	const { invocation, job, key, run } = graded;
	const { store, settings, versions, sandbox, signal } = invocation;
	const { overrides, votes } = resolveJudge(settings.judge.harness, judge);

	const judgementKey = digestValue({
		session: key,
		judge: judge.id,
		instructions: SYSTEM_PROMPT,
		rubric: judge.rubric,
		harness: settings.judge,
		overrides,
		votes,
	});
	const entry = store.judgement(key, job.attempt, judgementKey);

	const { value: judgement, cached } = await readOrFill(graded, entry, async () => {
		const { verdicts, sessions } = await castJudge(
			judge.id,
			{
				rubric: judge.rubric,
				overrides,
				votes,
				logs: store.logsOf(entry.directory),
			},
			run,
			{
				slot: async vote => await invocation.scheduler.run(job.votePriority, vote),
				evidence,
				sandbox,
				signal,
			},
		);
		return { version: versions.judge, verdicts, sessions };
	});

	return {
		outcome: judgeOutcome(judge, judgement.verdicts),
		sessions: judgement.sessions,
		version: judgement.version,
		cached,
	};
}

/** A fresh session has no stored step, so that every step fills its entry. */
async function readOrFill<Value extends JsonValue>(
	{ fresh }: Pick<Graded, 'fresh'>,
	{ directory, file, schema }: Entry<Value>,
	fill: () => Promise<Value>,
) {
	const cached = await readUnless(
		fresh,
		async () => await readJson(join(directory, file), schema),
	);
	if (typeof cached !== 'undefined') return { value: cached, cached: true };

	const value = await replaceDirectory(directory, async staging => {
		const filled = await fill();
		await writeJson(join(staging, file), filled);
		return filled;
	});
	return { value, cached: false };
}
