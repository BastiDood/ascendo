import { AscendoError } from '@ascendo/core';
import type { JudgeFailure, HarnessDescription } from '@ascendo/core/harness';
import type { GraderFailure } from '@ascendo/reporter';

import type { Vote } from '#grading/index.ts';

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
export type GradedReply = GraderFailure['reply'];
export type GradedRun = Pick<GraderFailure, 'case' | 'condition' | 'reply'>;
type GraderContext = Pick<GraderFailure, 'case' | 'condition' | 'reply' | 'kind' | 'grader'>;

export interface VoteSession extends Vote {
	readonly retry: number;
}

interface FailedSession {
	readonly reason: JudgeFailure['reason'];
	readonly session: HarnessDescription;
}

interface JudgeException {
	readonly reason: 'exception';
	readonly cause: unknown;
	readonly session?: never;
}

export class JudgeError extends AscendoError implements VoteSession {
	override readonly name = 'JudgeError';
	readonly judge: string;
	readonly vote: number;
	readonly retry: number;
	readonly reason: JudgeFailure['reason'] | 'exception';
	readonly session: HarnessDescription | undefined;

	constructor({ judge, vote, retry }: VoteSession, failure: FailedSession | JudgeException) {
		const { session } = failure;
		const outcome = typeof session?.outcome === 'undefined' ? '' : ` (\`${session.outcome}\`)`;
		const problem = failure.reason === 'missing_result' ? 'returned no result' : 'failed';
		const message = `Judge \`${judge}\` ${problem} for Vote \`${vote}\` on retry \`${retry}\`${outcome}.`;
		super(
			typeof session === 'undefined' ? message : [message, ...session.errors].join('\n'),
			failure.reason === 'exception' ? { cause: failure.cause } : {},
		);
		this.judge = judge;
		this.vote = vote;
		this.retry = retry;
		this.reason = failure.reason;
		this.session = session;
	}
}

/** Any failure of a Grader, an invalid score and a failed Judge included. Its `cause` is the failure. */
export class GraderError extends AscendoError {
	override readonly name = 'GraderError';
	readonly case: string;
	readonly condition: GradedRun['condition'];
	readonly grader: string;
	readonly reply: GradedReply;
	readonly kind: GraderFailure['kind'];

	constructor(
		{ case: evalCase, condition, reply, grader, kind }: GraderContext,
		options: ErrorOptions,
	) {
		const graded = replyLabel(condition, reply);
		const source = kind === 'check' ? 'Code Grader' : 'Judge';
		super(`${source} \`${grader}\` failed in case \`${evalCase}\` for ${graded}.`, options);
		this.case = evalCase;
		this.condition = condition;
		this.grader = grader;
		this.kind = kind;
		this.reply = reply;
	}

	/** Save the identity of each failure without copying arbitrary exceptions into reports. */
	diagnostic(): GraderFailure {
		const { case: id, condition, reply, kind, grader, cause } = this;
		const context = { case: id, condition, reply, kind, grader };
		if (!(cause instanceof JudgeError)) return context;

		const { judge, vote, retry, reason, session } = cause;
		const { errors = [], outcome } = session ?? {};
		const failed = { judge, vote, retry, reason, errors };
		return typeof outcome === 'undefined'
			? { ...context, vote: failed }
			: { ...context, vote: { ...failed, outcome } };
	}
}

function replyLabel(condition: GradedRun['condition'], reply: GradedReply) {
	switch (reply.kind) {
		case 'run':
			return `the \`${condition}\` run \`${reply.attempt}\``;
		case 'message':
			return `session \`${reply.session}\` of the \`${condition}\` condition`;
	}
}

/** A stop rejects `task` with the reason of `signal`. The Grader did not fail then. */
export async function withFailure<T>(
	failure: GraderContext,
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

/** Stop dispatch immediately. The report reads the accumulated failures after all readers settle. */
export function stopOnFailure(failure: AbortController, signal: AbortSignal) {
	let errors: AggregateError | undefined;
	return async <Value>(task: Promise<Value>) => {
		try {
			return await task;
		} catch (error) {
			if (error instanceof GraderError) {
				errors ??= new AggregateError([], 'Grading failed.');
				errors.errors.push(error);
			}
			if (!signal.aborted) failure.abort(errors ?? error);
			throw error;
		}
	};
}
