import { relative } from 'node:path';

import { toPosix } from '@ascendo/adapter/paths';
import type { AnsweredMessage, InterruptedRun } from '@ascendo/reporter';
import type { Writable } from 'type-fest';

import { lastOf } from '#run/attempts/index.ts';
import type { Invocation } from '#run/invocation.ts';
import { namedTriggers } from '#run/invoked.ts';
import type { PlannedConversation } from '#run/plan/index.ts';
import type { FinishedRun } from '#run/report/index.ts';
import { unionOf } from '#run/reuse.ts';
import { scoreRun } from '#run/score/index.ts';
import { isStale, sortVersions, type RunVersions } from '#run/stale.ts';

import type { Answer, GradedAttempt } from './open/index.ts';

type Subject = Pick<PlannedConversation, 'case' | 'condition'>;

export function finishRun(
	invocation: Invocation,
	{ case: { id }, condition }: Subject,
	{ standing, answers, graders }: GradedAttempt,
	attempt: number,
) {
	const { entry } = lastOf(answers);
	const { score, passed } = scoreRun(graders);
	const versions = {
		run: [entry.session.version],
		judge: sortVersions(new Set(answers.flatMap(({ judgeVersions }) => judgeVersions))),
	} satisfies RunVersions;

	const [first, ...others] = answers;
	const run: Writable<FinishedRun> = {
		case: id,
		condition,
		attempt,
		status: standing,
		messages: [
			describeMessage(invocation, first),
			...others.map(answer => describeMessage(invocation, answer)),
		],
		versions,
		stale: isStale(versions, invocation.versions),
		score,
		passed,
		graders,
		// The messages before the last one put their reads into its context. A pin depends on them too.
		observed: unionOf(answers.map(({ entry: { session } }) => session.observed)),
	};
	if (typeof entry.evidence !== 'undefined') run.changes = entry.evidence.changes;
	return run;
}

function describeMessage(
	{ root, settings, plugins }: Invocation,
	{ case: { id, triggers }, entry, own, checks, judgeSessions }: Answer,
) {
	const { session, triggers: fired, pessimized, disclosed } = entry.session;
	return {
		case: id,
		id: entry.id,
		reused: !own,
		checks,
		triggers: namedTriggers(settings.run.harness, plugins, fired, triggers.expected),
		session,
		judgeSessions,
		pessimized,
		disclosed,
		directory: toPosix(relative(root, entry.directory)),
	} satisfies AnsweredMessage;
}

export function interruptedRun({ case: { id }, condition }: Subject, attempt: number) {
	return { case: id, condition, attempt, status: 'interrupted' } satisfies InterruptedRun;
}
