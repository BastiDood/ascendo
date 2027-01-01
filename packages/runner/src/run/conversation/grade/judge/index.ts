import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { redactValue } from '@ascendo/adapter/redact';
import { settleAll } from '@ascendo/adapter/settle';
import type { AdapterSettings } from '@ascendo/core';
import type { JudgeOutcome, Scheduling } from '@ascendo/core/harness';
import { VoteOutput, type VoteVerdict } from '@ascendo/reporter';
import { z } from 'zod';

import { filesOf } from '#evidence/index.ts';
import {
	REFERENCE,
	SYSTEM_PROMPT,
	type Ballot,
	type Judged,
	type JudgeSession,
	type Vote,
} from '#grading/index.ts';
import { EvidenceError, JudgeError } from '#run/conversation/grade/errors.ts';
import type { GradedSession } from '#run/conversation/grade/session.ts';
import { SessionWorkspace } from '#run/conversation/grade/workspace.ts';
import { emptySessionDirectories, type SessionPaths } from '#run/conversation/homes.ts';
import type { StartedHarness, StartedJudge } from '#run/usage.ts';
import { describeSession, ReportedDescription, Totals } from '#session/index.ts';
import { openStoredDatabase } from '#snapshots/index.ts';
import { TemporaryDirectory } from '#temporary.ts';

import { judgeDatabases } from './databases/index.ts';
import { JudgeTranscripts } from './transcripts.ts';
import { castVotes, InvalidVoteError, readVote, type VoteRequest } from './votes.ts';

export { JudgeTranscripts };

interface JudgeSource {
	readonly judges: StartedHarness;
	/** The directories that every Judge of the Session uses. */
	readonly paths: SessionPaths;
	readonly session: GradedSession;
	readonly transcripts: JudgeTranscripts;
	readonly sharedTurns: number;
}

const ReportedJudge = z.strictObject({
	session: ReportedDescription,
	totals: Totals.exactOptional(),
	result: z.discriminatedUnion('type', [
		z.strictObject({ type: z.literal('output'), value: z.unknown() }),
		z.strictObject({
			type: z.literal('failure'),
			reason: z.enum(['missing_result', 'session_error']),
		}),
		z.strictObject({
			type: z.literal('invalid_output'),
			reason: z.enum(['missing_output', 'invalid_json', 'structured_output_retries']),
		}),
	]),
}) satisfies z.ZodType<JudgeOutcome>;

export type PreparedJudge = Awaited<ReturnType<typeof prepareJudge>>;

/** Every Judge of this Session reads the same prepared Evidence. */
export async function prepareJudge(resources: AsyncDisposableStack, source: JudgeSource) {
	const { judges, paths, session } = source;
	const { home, cwd, state, temp } = paths;
	await emptySessionDirectories(resources, paths);

	const {
		evidence,
		conversation: {
			messages: [root],
		},
	} = session;
	const { databases } = filesOf(evidence.directory);

	try {
		await stageEvidence(cwd, source);
	} catch (error) {
		throw new EvidenceError('Could not stage Judge Evidence.', { cause: error });
	}

	const cast = await judges.sessions.prepareJudge({
		resources,
		home,
		cwd,
		state,
		databases: judgeDatabases({
			ddl: evidence.ddl,
			world: root.case.world,
			open: openStoredDatabase.bind(null, databases),
		}),
		instructions: SYSTEM_PROMPT,
		output: VoteOutput,
	});
	return { cast, temp };
}

async function stageEvidence(
	cwd: string,
	{
		session: { workspaces, conversation, earlier, evidence },
		transcripts,
		sharedTurns,
	}: JudgeSource,
) {
	if (earlier === null) {
		throw new TypeError('This machine lacks the Evidence of an earlier message.');
	}

	const workspace = new SessionWorkspace(
		workspaces,
		{ start: conversation.start, earlier },
		evidence,
	);
	await mkdir(cwd, { recursive: true });
	await settleAll([
		transcripts.stage(join(cwd, '+transcripts'), [...earlier, evidence], sharedTurns),
		writeFile(join(cwd, '+transcript.md'), REFERENCE),
		workspace.copyTo(join(cwd, '+workspace')),
	]);
}

export interface JudgeContext {
	readonly judges: StartedJudge;
	readonly signal: AbortSignal;
	readonly prepared: PreparedJudge;
	readonly order: Scheduling['votes'];
	readonly slot: <T>(remaining: number, task: () => Promise<T>) => Promise<T>;
}

export async function judge(context: JudgeContext, ballot: Ballot) {
	const ballots = await castVotes(
		ballot.votes,
		context.order,
		context.judges.maxRetries,
		async request => await castInSlot(context, ballot, request),
	);
	if (ballots instanceof InvalidVoteError) return ballots;

	const verdicts: VoteVerdict[] = [];
	const sessions: JudgeSession[] = [];
	for (const { verdict, session } of ballots) {
		verdicts.push(verdict);
		sessions.push(session);
	}
	return { verdicts, sessions } satisfies Judged;
}

async function castInSlot(
	context: JudgeContext,
	{ id, prompt, settings, logs }: Ballot,
	{ vote, remaining, retry }: VoteRequest,
) {
	return await context.slot(
		remaining,
		async () =>
			await castVote({
				judges: context.judges,
				signal: context.signal,
				vote: { judge: id, vote },
				retry,
				prompt,
				settings,
				prepared: context.prepared,
				raw: join(logs, `${vote}.retry-${retry}.jsonl`),
			}),
	);
}

async function castVote({
	vote,
	retry,
	prompt,
	settings,
	prepared: { cast, temp: parent },
	raw,
	judges: { sessions, meter },
	signal,
}: BallotOptions) {
	await using temp = await TemporaryDirectory.forVote(parent);
	let reported: JudgeOutcome;
	try {
		reported = await cast({
			prompt,
			settings,
			temp: temp.path,
			raw,
			signal,
			// Every vote that ends with a result costs, also one whose verdict is invalid.
			onTotals: meter.start(),
		});
	} catch (error) {
		throw signal.aborted && error === signal.reason
			? error
			: new JudgeError({ ...vote, retry }, { reason: 'exception', cause: error });
	}

	const { session, totals, result } = redactValue(reported, ReportedJudge, sessions.credential);
	const verdict = readVote({ ...vote, retry }, { result, session });
	if (verdict instanceof InvalidVoteError) {
		signal.throwIfAborted();
		return verdict;
	}

	return {
		verdict,
		session: {
			...vote,
			session: describeSession(session, totals),
		} satisfies JudgeSession,
	};
}

interface BallotOptions extends Pick<JudgeContext, 'judges' | 'signal'> {
	readonly vote: Vote;
	readonly retry: number;
	readonly prompt: string;
	readonly settings: AdapterSettings;
	readonly prepared: PreparedJudge;
	readonly raw: string;
}
