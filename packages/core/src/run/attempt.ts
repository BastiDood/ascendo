import { join, relative } from 'node:path';

import type { JsonValue } from 'type-fest';

import { toPosix } from '#posix.ts';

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
	type GradedRun,
} from './grade/index.ts';
import { locationsOf, type Spell } from './history/index.ts';
import type { Invocation } from './invocation.ts';
import { launch, sessionKey, startOf, type Launched, type Start } from './launch.ts';
import type { AttemptJob } from './plan/index.ts';
import type { FinishedRun } from './report.ts';
import { scoreRun } from './score/index.ts';
import { statusOf } from './session.ts';
import { settingsValue } from './settings.ts';
import { settleAll, settledValue } from './settle.ts';
import { Calls, writeSession, type Entry, type StoredSession } from './store.ts';
import { createTranscript } from './transcript.ts';
import { nameOf } from './workspaces.ts';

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
	const { case: evalCase, arm, attempt } = job;
	const start = await startOf(invocation, evalCase, job.turn);
	const key = sessionKey(
		invocation,
		arm,
		{ digest: start.digest, plugins: evalCase.plugins },
		{
			case: evalCase.id,
			prompt: evalCase.prompt,
			overrides: evalCase.overrides,
		},
	);

	store.keep(store.attemptDirectory(key, attempt));
	const cachedSession = await readUnless(
		force,
		async () => await store.readSession(key, attempt),
	);
	const { session, triggers, changes } =
		cachedSession ??
		(await invocation.workspaces.run(
			key,
			async cwd =>
				await invocation.scheduler.run(
					job.priority,
					async () => await runAttemptSession(invocation, job, { key, start, cwd }),
				),
		));

	const graded: Graded = {
		invocation,
		job,
		key,
		run: { case: evalCase.id, arm, attempt },
		fresh: typeof cachedSession === 'undefined',
	};
	const { graders, judgeSessions, cached } = await gradeAttempt(graded, changes);

	const { score, passed } = scoreRun(graders);
	const status = statusOf(session.errors);

	return {
		case: evalCase.id,
		arm,
		attempt,
		status,
		reused: reusedOf({ fresh: graded.fresh, cached }),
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

/** Whether the session and the grades came from the store. */
interface Reuse {
	readonly fresh: boolean;
	readonly cached: boolean;
}

function reusedOf({ fresh, cached }: Reuse) {
	if (fresh) return 'none';
	return cached ? 'grade' : 'session';
}

/** Where the session of an attempt runs: its session key, its start, and its working directory. */
interface AttemptSession {
	readonly key: string;
	readonly start: Start;
	readonly cwd: string;
}

async function runAttemptSession(
	invocation: Invocation,
	{ case: evalCase, arm, attempt }: AttemptJob<Case>,
	{ key, start, cwd }: AttemptSession,
) {
	const directory = invocation.store.attemptDirectory(key, attempt);
	const raw = invocation.store.rawLogOf(directory);
	return await replaceDirectory(directory, async staging => {
		await using launched = await launch(invocation, {
			arm,
			start,
			kind: 'agent',
			prompt: evalCase.prompt,
			overrides: evalCase.overrides,
			id: crypto.randomUUID(),
			raw,
			cwd,
			plugins: evalCase.plugins,
		});
		const { config, home, harness } = invocation.sandbox;
		return await storeSession(
			{ staging, config, home, spell: harness.sessions.spell },
			launched,
		);
	});
}

interface SessionTarget {
	readonly staging: string;
	/** The `CLAUDE_CONFIG_DIR` of the session, which its logs name. */
	readonly config: string;
	/** The home of the session, which its logs name. */
	readonly home: string;
	readonly spell: Spell;
}

async function storeSession(
	{ staging, config, home, spell }: SessionTarget,
	{ cwd, worlds, plugins, agent: { outcome, session, changes, calls } }: Launched,
) {
	const stored = {
		session,
		triggers: [...outcome.triggers],
		changes,
	} satisfies StoredSession;
	await writeSession(staging, {
		messages: outcome.messages,
		workspace: cwd,
		worlds,
		stored,
		locations: locationsOf({ cwd, config, home }, plugins, spell),
		trace: {
			skills: [...outcome.skills],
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
		join(invocation.judging, `${nameOf(key)}-${job.attempt}`),
	);
	const [checking, judging] = await Promise.allSettled([
		checkAttempt(graded, changes),
		settleAll(job.case.judges.map(async judge => await judgeAttempt(graded, judge, evidence))),
	]);

	const {
		value: { graders },
		cached: checkCached,
	} = settledValue(checking);
	const judged = settledValue(judging);

	return {
		graders: [...graders, ...judged.map(({ outcome }) => outcome)],
		judgeSessions: judged.flatMap(({ sessions }) => sessions),
		cached: checkCached && judged.every(({ cached }) => cached),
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
	const { store, settings, sandbox, signal } = invocation;
	const { settings: resolved, votes } = resolveJudge(settings.judge, judge.frontMatter);

	const judgementKey = digestValue({
		session: key,
		judge: judge.id,
		rubric: judge.rubric,
		settings: settingsValue(resolved),
		votes,
	});
	const entry = store.judgement(key, job.attempt, judgementKey);

	const { value: judgement, cached } = await readOrFill(
		graded,
		entry,
		async () =>
			await castJudge(
				judge.id,
				{
					rubric: judge.rubric,
					settings: resolved,
					votes,
					logs: store.logsOf(entry.directory),
				},
				run,
				{
					prompt: job.case.prompt,
					slot: async vote => await invocation.scheduler.run(job.votePriority, vote),
					evidence,
					sandbox,
					signal,
				},
			),
	);

	return {
		outcome: judgeOutcome(judge, judgement.verdicts),
		sessions: judgement.sessions,
		cached,
	};
}

/** A fresh session has no stored step, so that every step fills its entry. */
async function readOrFill<Value extends JsonValue>(
	{ fresh, invocation }: Graded,
	{ directory, file, schema }: Entry<Value>,
	fill: () => Promise<Value>,
) {
	invocation.store.keep(directory);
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
