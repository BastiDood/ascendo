import { AscendoError } from '@ascendo/core';
import type { Except } from 'type-fest';

import type { Condition } from '#run/condition.ts';
import { gradersOf, type CaseGraders, type NamedGrader } from '#run/discover/index.ts';
import type { CheckGrade, JudgeGrade, GraderOutcome } from '#run/score/index.ts';

import type { CheckEvidence } from './checks/index.ts';
import { judge, type Ballot, type JudgeContext } from './judge/index.ts';
import { EvidenceError } from './session.ts';

export { CheckEvidence } from './checks/index.ts';
export { SessionEvidence } from './session.ts';
export { tally } from './judge/index.ts';

export { codeDigests, graderSources, type CodeDigests } from './digest.ts';
export { judgeDigests, prepareJudge, StoredJudgement, scrubJudgement } from './judge/index.ts';
export { SCORE, scrubScore, type Score } from './score.ts';
export type {
	Ballot,
	DigestedJudge,
	JudgeContext,
	Judged,
	JudgeDigests,
	JudgeSession,
} from './judge/index.ts';

/** The last reply of a numbered Run or the reply to an earlier message in one Session. */
export type GradedReply = NumberedRun | EarlierReply;

interface NumberedRun {
	readonly kind: 'run';
	readonly attempt: number;
}

interface EarlierReply {
	readonly kind: 'message';
	readonly session: string;
}

/** What a grader grades, so that a failure names it. */
export interface GradedRun {
	readonly case: string;
	readonly condition: Condition;
	readonly reply: GradedReply;
}

interface GraderFailure extends GradedRun {
	readonly grader: string;
}

/** Any failure of a Grader, an invalid score and a failed Judge included. Its `cause` is the failure. */
export class GraderError extends AscendoError {
	override readonly name = 'GraderError';
	readonly case: string;
	readonly condition: Condition;
	readonly grader: string;

	constructor(
		{ case: evalCase, condition, reply, grader }: GraderFailure,
		options: ErrorOptions,
	) {
		const graded = replyLabel(condition, reply);
		super(`Grader \`${grader}\` failed in case \`${evalCase}\` for ${graded}.`, options);
		this.case = evalCase;
		this.condition = condition;
		this.grader = grader;
	}
}

function replyLabel(condition: Condition, reply: GradedReply) {
	switch (reply.kind) {
		case 'run':
			return `the \`${condition}\` run \`${reply.attempt}\``;
		case 'message':
			return `session \`${reply.session}\` of the \`${condition}\` condition`;
	}
}

export async function checkGrader(
	run: GradedRun,
	ctx: CheckEvidence,
	{ id, grader: { check } }: NamedGrader,
) {
	return await withFailure({ ...run, grader: id }, async () => {
		const { value, rationale } = await check.evaluate(ctx);
		return { value, score: Number(value), rationale };
	});
}

export async function castJudge(run: GradedRun, judging: JudgeContext, ballot: Ballot) {
	return await withFailure(
		{ ...run, grader: ballot.id },
		async () => await judge(judging, ballot),
		judging.signal,
	);
}

type Settings = Pick<GraderOutcome, 'weight' | 'zeroOnFailure'>;
type CheckResult = Except<CheckGrade, keyof Settings>;
type JudgeResult = Except<JudgeGrade, keyof Settings>;
export type GradeResult = CheckResult | JudgeResult;

interface CaseCheck extends CheckResult {
	readonly settings: Settings;
}

interface CaseJudge extends JudgeResult {
	readonly settings: Settings;
}

/** Apply the current Case settings even when the Store supplied the result. */
export function caseGrades(results: Iterable<CaseCheck | CaseJudge>) {
	const grades: GraderOutcome[] = [];
	for (const {
		settings: { weight, zeroOnFailure },
		...result
	} of results) {
		grades.push({ ...result, weight, zeroOnFailure });
	}
	return grades;
}

/** The Case never sent its message. No Grader can tell how the agent would have answered it. */
export function blockedGrades(graders: CaseGraders, blocker: string) {
	return Array.from(
		gradersOf(graders),
		({ id, settings: { weight, zeroOnFailure } }) =>
			({
				kind: 'check',
				id,
				weight,
				zeroOnFailure,
				score: 0,
				value: null,
				reused: false,
				rationale: `A Grader of Case \`${blocker}\` ended the conversation before this message.`,
			}) satisfies GraderOutcome,
	);
}

/** A stop rejects `task` with the reason of `signal`. The Grader did not fail then. */
export async function withFailure<T>(
	failure: GraderFailure,
	task: () => Promise<T>,
	signal?: AbortSignal,
) {
	try {
		return await task();
	} catch (error) {
		if (error instanceof EvidenceError) throw error;
		throw signal?.aborted === true && error === signal.reason
			? error
			: new GraderError(failure, { cause: error });
	}
}
