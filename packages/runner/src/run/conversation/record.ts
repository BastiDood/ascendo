import { relative } from 'node:path';

import { toPosix } from '@ascendo/adapter/paths';
import type {
	AnsweredMessage,
	Condition,
	FinishedRun,
	GraderOutcome,
	HarnessVersions,
	InterruptedRun,
} from '@ascendo/reporter';
import type { Writable } from 'type-fest';

import { lastOf, type FinalStanding, type Replies } from '#attempts/index.ts';
import type { SessionGrades } from '#grading/index.ts';
import { unionOf } from '#reuse/index.ts';
import { scoreRun } from '#score/index.ts';
import type { StoredReply } from '#store/index.ts';
import { triggersFor, type Case } from '#suite/discover/index.ts';
import type { PlannedMessage } from '#suite/index.ts';
import { isStale, sortVersions, type RunVersions } from '#versions/index.ts';

import type { ObservedCopy } from './send/index.ts';
import { namedTriggers } from './triggers.ts';

/** What the record of a Run tells besides the Run itself. */
export interface RecordContext {
	/** The project directory. A record names the directory of a Session below it. */
	readonly root: string;
	/** The ID of the harness of the agent. */
	readonly harness: string;
	readonly plugins: ReadonlyMap<string, ObservedCopy>;
	readonly versions: HarnessVersions;
}

/** One answered message of an Attempt. */
export interface Answer {
	readonly message: PlannedMessage;
	readonly reply: StoredReply;
	/** This Invocation ran the Session. */
	readonly own: boolean;
	/** The grades that decide whether the next message follows. Empty for the message of the Case itself. */
	readonly checks: readonly GraderOutcome[];
	readonly votes: Pick<SessionGrades, 'judgeSessions' | 'judgeVersions'>;
}

/** An Attempt that ended with the grades of its Case. */
export interface GradedAttempt {
	readonly standing: FinalStanding;
	readonly answers: Replies<Answer>;
	readonly graders: readonly GraderOutcome[];
}

/** What a Run evaluates. */
export interface Subject {
	readonly case: Pick<Case, 'id'>;
	readonly condition: Condition;
}

/** A finished Run without its number. An edit can change which Attempts count before it. */
type Finished = Omit<FinishedRun, 'attempt'>;
export type UnnumberedRun = Finished | Omit<InterruptedRun, 'attempt'>;

export function finishRun(
	context: RecordContext,
	{ case: { id }, condition }: Subject,
	{ standing, answers, graders }: GradedAttempt,
) {
	const { reply } = lastOf(answers);
	const { score, passed } = scoreRun(graders);
	const versions = {
		run: [reply.session.version],
		judge: sortVersions(new Set(answers.flatMap(({ votes }) => votes.judgeVersions))),
	} satisfies RunVersions;

	const [first, ...others] = answers;
	const run: Writable<Finished> = {
		case: id,
		condition,
		status: standing,
		messages: [
			describeMessage(context, first),
			...others.map(answer => describeMessage(context, answer)),
		],
		versions,
		stale: isStale(versions, context.versions),
		score,
		passed,
		graders,
		// The messages before the last one put their reads into its context. A pin depends on them too.
		observed: unionOf(answers.map(({ reply: { session } }) => session.observed)),
	};
	if (typeof reply.evidence !== 'undefined') run.changes = reply.evidence.changes;
	return run;
}

function describeMessage(
	{ root, harness, plugins }: RecordContext,
	{ message, reply, own, checks, votes: { judgeSessions } }: Answer,
) {
	const { id, triggers } = message.case;
	const { session, triggers: fired, pessimized, disclosed } = reply.session;
	return {
		case: id,
		id: reply.id,
		reused: !own,
		checks,
		triggers: namedTriggers(plugins, fired, triggersFor(harness, triggers).toArray()),
		session,
		judgeSessions,
		pessimized,
		disclosed,
		directory: toPosix(relative(root, reply.directory)),
	} satisfies AnsweredMessage;
}

export function interruptedRun({ case: { id }, condition }: Subject, attempt: number) {
	return { case: id, condition, attempt, status: 'interrupted' } satisfies InterruptedRun;
}
