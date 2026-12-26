import { mkdir, writeFile } from 'node:fs/promises';
import { basename, join, relative } from 'node:path';

import { toPosix } from '@ascendo/adapter/paths';
import { redactValue } from '@ascendo/adapter/redact';
import { settleAll } from '@ascendo/adapter/settle';
import { AscendoError, type AdapterSettings } from '@ascendo/core';
import type { Scheduling } from '@ascendo/core/harness';
import { VoteVerdict as Verdict } from '@ascendo/reporter';
import { z } from 'zod';

import { filesOf, type EvidenceFiles, readManifest, transcriptLines } from '#evidence/index.ts';
import { copyTree, ifExists } from '#files/index.ts';
import type { Ballot, Judged, JudgeSession, Vote } from '#grading/index.ts';
import { SYSTEM_PROMPT } from '#grading/judge.ts';
import { renderSession } from '#grading/reference/index.ts';
import { EvidenceError, type GradedSession } from '#run/conversation/grade/session.ts';
import { SessionWorkspace } from '#run/conversation/grade/workspace.ts';
import { emptySessionDirectories, type SessionPaths } from '#run/conversation/homes.ts';
import type { Sandbox } from '#run/conversation/send/launch/agent.ts';
import { ReportedJudge } from '#run/reported.ts';
import { castVotes } from '#run/schedule.ts';
import { describeSession } from '#session/index.ts';
import { openStoredDatabase } from '#snapshots/index.ts';
import { TemporaryDirectory } from '#temporary.ts';

import { judgeDatabases } from './databases/index.ts';

export class JudgeError extends AscendoError implements Vote {
	override readonly name = 'JudgeError';
	readonly judge: string;
	readonly vote: number;

	constructor({ judge, vote }: Vote, reason: string, options?: ErrorOptions) {
		super(`Judge \`${judge}\`, vote \`${vote}\`: ${reason}`, options);
		this.judge = judge;
		this.vote = vote;
	}
}

interface JudgeSource {
	readonly sandbox: Sandbox;
	/** The directories that every Judge of the Session uses. */
	readonly paths: SessionPaths;
	readonly session: GradedSession;
}

export type PreparedJudge = Awaited<ReturnType<typeof prepareJudge>>;

/** The first scheduled Vote opens the shared resources. Every Judge of this Session reuses them. */
export async function prepareJudge(
	resources: AsyncDisposableStack,
	{ sandbox: { judges }, paths, session }: JudgeSource,
) {
	const { home, cwd, state, temp } = paths;
	await emptySessionDirectories(resources, paths);

	const { evidence, start } = session;
	const files = filesOf(evidence.directory);

	try {
		await stageEvidence(cwd, session, files);
	} catch (error) {
		throw new EvidenceError('Could not stage Judge Evidence.', { cause: error });
	}

	const cast = await judges.prepareJudge({
		resources,
		home,
		cwd,
		state,
		databases: judgeDatabases({
			ddl: evidence.ddl,
			world: start.world,
			open: openStoredDatabase.bind(null, files.databases),
		}),
		instructions: SYSTEM_PROMPT,
		output: Verdict,
	});
	return { cast, cwd, temp };
}

async function stageEvidence(
	cwd: string,
	{ restore, finals, evidence, start }: GradedSession,
	{ blobs, manifest, transcript }: EvidenceFiles,
) {
	const workspace = new SessionWorkspace(finals, start, evidence);
	const index = await readManifest(manifest, restore);
	await mkdir(cwd, { recursive: true });
	await settleAll([
		writeFile(join(cwd, '+evidence.md'), renderSession(index)),
		writeFile(join(cwd, '+transcript.jsonl'), transcriptLines(transcript, restore)),
		// Most sessions return no inline file.
		ifExists(async () => {
			await copyTree(blobs, join(cwd, basename(blobs)));
		}),
		workspace.copyTo(join(cwd, '+workspace')),
	]);
}

export interface JudgeContext {
	readonly sandbox: Sandbox;
	readonly signal: AbortSignal;
	readonly prepare: () => Promise<PreparedJudge>;
	readonly voteOrder: Scheduling['votes'];
	readonly slot: <T>(remaining: number, task: () => Promise<T>) => Promise<T>;
}

export async function judge(context: JudgeContext, ballot: Ballot) {
	const ballots = await castVotes(
		ballot.votes,
		context.voteOrder,
		async (vote, remaining) => await castInSlot(context, ballot, { vote, remaining }),
	);

	return {
		verdicts: ballots.map(({ verdict }) => verdict),
		sessions: ballots.map(({ session }) => session),
	} satisfies Judged;
}

async function castInSlot(
	context: JudgeContext,
	{ id, rubric, settings, logs }: Ballot,
	{ vote, remaining }: { vote: number; remaining: number },
) {
	return await context.slot(
		remaining,
		async () =>
			await castVote({
				sandbox: context.sandbox,
				signal: context.signal,
				vote: { judge: id, vote },
				rubric,
				settings,
				prepared: await context.prepare(),
				raw: join(logs, `${vote}.jsonl`),
			}),
	);
}

async function castVote({
	vote,
	rubric,
	settings,
	prepared: { cast, cwd, temp: parent },
	raw,
	sandbox,
	signal,
}: BallotOptions) {
	await using temp = await TemporaryDirectory.forVote(parent);
	const scratch = toPosix(relative(cwd, temp.path));
	const reported = await cast({
		prompt: `<grading_criteria>\n${rubric}\n</grading_criteria>\nPrivate temporary directory (already created): \`${scratch}/\``,
		settings,
		temp: temp.path,
		raw,
		signal,
		// Every vote that ends with a result costs, also one whose verdict is invalid.
		onTotals: sandbox.ledger.meter('judge'),
	});

	const { session, totals, result } = redactValue(
		reported,
		ReportedJudge,
		sandbox.judges.credential,
	);
	if (result.type === 'failure') throw new JudgeError(vote, result.reason);

	let verdict: Verdict;
	try {
		verdict = Verdict.parse(result.value);
	} catch (error) {
		throw error instanceof z.ZodError
			? new JudgeError(vote, 'the session returned no valid verdict.', { cause: error })
			: error;
	}

	return {
		verdict,
		session: {
			...vote,
			session: describeSession(session, totals),
		} satisfies JudgeSession,
	};
}

interface BallotOptions extends Pick<JudgeContext, 'sandbox' | 'signal'> {
	readonly vote: Vote;
	readonly rubric: string;
	readonly settings: AdapterSettings;
	readonly prepared: PreparedJudge;
	readonly raw: string;
}
