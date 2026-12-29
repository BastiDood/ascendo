import { mkdir, writeFile } from 'node:fs/promises';
import { basename, join, relative } from 'node:path';

import { toPosix } from '@ascendo/adapter/paths';
import { redactValue } from '@ascendo/adapter/redact';
import { settleAll } from '@ascendo/adapter/settle';
import type { AdapterSettings } from '@ascendo/core';
import type { JudgeOutcome, Scheduling } from '@ascendo/core/harness';
import { VoteVerdict as Verdict } from '@ascendo/reporter';
import { z } from 'zod';

import { filesOf, type EvidenceFiles, readManifest, transcriptLines } from '#evidence/index.ts';
import { copyTree, ifExists } from '#files/index.ts';
import {
	renderSession,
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
import { castVotes, InvalidVoteError, readVote, type VoteRequest } from './votes.ts';

interface JudgeSource {
	readonly judges: StartedHarness;
	/** The directories that every Judge of the Session uses. */
	readonly paths: SessionPaths;
	readonly session: GradedSession;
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

/** The first scheduled Vote opens the shared resources. Every Judge of this Session reuses them. */
export async function prepareJudge(
	resources: AsyncDisposableStack,
	{ judges, paths, session }: JudgeSource,
) {
	const { home, cwd, state, temp } = paths;
	await emptySessionDirectories(resources, paths);

	const {
		evidence,
		conversation: {
			messages: [root],
		},
	} = session;
	const files = filesOf(evidence.directory);

	try {
		await stageEvidence(cwd, session, files);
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
			open: openStoredDatabase.bind(null, files.databases),
		}),
		instructions: SYSTEM_PROMPT,
		output: Verdict,
	});
	return { cast, cwd, temp };
}

async function stageEvidence(
	cwd: string,
	{ restore, workspaces, conversation, earlier, evidence }: GradedSession,
	{ blobs, manifest, transcript }: Pick<EvidenceFiles, 'blobs' | 'manifest' | 'transcript'>,
) {
	const workspace = new SessionWorkspace(
		workspaces,
		{ start: conversation.start, earlier },
		evidence,
	);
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
	readonly judges: StartedJudge;
	readonly signal: AbortSignal;
	readonly prepare: () => Promise<PreparedJudge>;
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
	return ballots instanceof InvalidVoteError
		? ballots
		: ({
				verdicts: ballots.map(({ verdict }) => verdict),
				sessions: ballots.map(({ session }) => session),
			} satisfies Judged);
}

async function castInSlot(
	context: JudgeContext,
	{ id, rubric, settings, logs }: Ballot,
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
				rubric,
				settings,
				prepared: await context.prepare(),
				raw: join(logs, `${vote}.retry-${retry}.jsonl`),
			}),
	);
}

async function castVote({
	vote,
	retry,
	rubric,
	settings,
	prepared: { cast, cwd, temp: parent },
	raw,
	judges: { sessions, meter },
	signal,
}: BallotOptions) {
	await using temp = await TemporaryDirectory.forVote(parent);
	const scratch = toPosix(relative(cwd, temp.path));
	let reported: JudgeOutcome;
	try {
		reported = await cast({
			prompt: `<grading_criteria>\n${rubric}\n</grading_criteria>\nPrivate temporary directory (already created): \`${scratch}/\``,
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
	readonly rubric: string;
	readonly settings: AdapterSettings;
	readonly prepared: PreparedJudge;
	readonly raw: string;
}
