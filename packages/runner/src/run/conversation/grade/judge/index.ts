import { mkdir, writeFile } from 'node:fs/promises';
import { basename, join, relative } from 'node:path';

import { toPosix } from '@ascendo/adapter/paths';
import { redactValue } from '@ascendo/adapter/redact';
import { settleAll } from '@ascendo/adapter/settle';
import { AscendoError, type AdapterSettings } from '@ascendo/core';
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
import { EvidenceError } from '#run/conversation/grade/errors.ts';
import type { GradedSession } from '#run/conversation/grade/session.ts';
import { SessionWorkspace } from '#run/conversation/grade/workspace.ts';
import { emptySessionDirectories, type SessionPaths } from '#run/conversation/homes.ts';
import type { StartedHarness } from '#run/usage.ts';
import { describeSession, ReportedDescription, Totals } from '#session/index.ts';
import { openStoredDatabase } from '#snapshots/index.ts';
import { TemporaryDirectory } from '#temporary.ts';

import { judgeDatabases } from './databases/index.ts';
import { castVotes } from './votes.ts';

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
		z.strictObject({ type: z.literal('failure'), reason: z.string() }),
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
	readonly judges: StartedHarness;
	readonly signal: AbortSignal;
	readonly prepare: () => Promise<PreparedJudge>;
	readonly order: Scheduling['votes'];
	readonly slot: <T>(remaining: number, task: () => Promise<T>) => Promise<T>;
}

export async function judge(context: JudgeContext, ballot: Ballot) {
	const ballots = await castVotes(
		ballot.votes,
		context.order,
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
				judges: context.judges,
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
	judges: { sessions, meter },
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
		onTotals: meter.start(),
	});

	const { session, totals, result } = redactValue(reported, ReportedJudge, sessions.credential);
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

interface BallotOptions extends Pick<JudgeContext, 'judges' | 'signal'> {
	readonly vote: Vote;
	readonly rubric: string;
	readonly settings: AdapterSettings;
	readonly prepared: PreparedJudge;
	readonly raw: string;
}
