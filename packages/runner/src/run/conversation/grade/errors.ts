import { AscendoError } from '@ascendo/core';
import type { Condition } from '@ascendo/reporter';

export class EvidenceError extends Error {
	override readonly name = 'EvidenceError';
}

export class UnrecoverableScoreError extends AscendoError {
	override readonly name = 'UnrecoverableScoreError';
	readonly session: string;

	constructor(session: string) {
		super(
			`Cannot compute a missing score of Session \`${session}\` without its Evidence. Run \`asc run full --refresh all\` for the affected Case.`,
		);
		this.session = session;
	}
}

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
	readonly kind: 'check' | 'judge';
	readonly grader: string;
}

/** Any failure of a Grader, an invalid score and a failed Judge included. Its `cause` is the failure. */
export class GraderError extends AscendoError {
	override readonly name = 'GraderError';
	readonly case: string;
	readonly condition: Condition;
	readonly grader: string;
	readonly kind: GraderFailure['kind'];

	constructor(
		{ case: evalCase, condition, reply, grader, kind }: GraderFailure,
		options: ErrorOptions,
	) {
		const graded = replyLabel(condition, reply);
		const source = kind === 'check' ? 'Code Grader' : 'Judge';
		super(`${source} \`${grader}\` failed in case \`${evalCase}\` for ${graded}.`, options);
		this.case = evalCase;
		this.condition = condition;
		this.grader = grader;
		this.kind = kind;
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
