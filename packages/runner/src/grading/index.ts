import type { EvidenceSource } from '@ascendo/core';
import type { NonEmptyTuple } from 'type-fest';

import type { Case, CaseGraders } from '#suite/discover/index.ts';

import type { CodeDigests } from './digest.ts';
import type { JudgeDigests } from './judge.ts';
import type { PlannedCheck, PlannedScore } from './plan.ts';
import { SCORE } from './score.ts';

export { codeDigests, graderSources } from './digest.ts';
export {
	judgeDigests,
	scrubJudgement,
	StoredJudgement,
	SYSTEM_PROMPT,
	tally,
	type Ballot,
	type Judged,
	type JudgeSession,
	type Vote,
} from './judge.ts';
export {
	blockedGrades,
	gradesOf,
	readScored,
	type Scored,
	type SessionGrades,
} from './outcomes.ts';
export { REFERENCE } from './reference/index.ts';
export { scrubScore } from './score.ts';
export type { CodeDigests, JudgeDigests, PlannedCheck, PlannedScore };
export type { Score } from './score.ts';
export type { PlannedJudge } from './plan.ts';

/** The digests of the Graders for one Harness. The Votes come from its judge harness. */
export interface GraderDigests {
	readonly codeDigests: CodeDigests;
	readonly judgeDigests: JudgeDigests;
}

interface GradedMessage {
	readonly case: Case;
}

/** The scores that the replies to one message need. */
export interface MessageScores {
	/** Every Grader of the Case. They score its Runs. */
	readonly scores: readonly PlannedScore[];
	/** Those that decide whether another message follows. */
	readonly blocking: readonly PlannedScore[];
}

/** The scores that each message of a conversation needs from its replies. */
export async function planScores(
	{ codeDigests, judgeDigests }: GraderDigests,
	[first, ...others]: Readonly<NonEmptyTuple<GradedMessage>>,
) {
	return await Promise.all([
		scoresOf(first),
		...others.map(async message => await scoresOf(message)),
	]);

	async function scoresOf({ case: subject }: GradedMessage): Promise<MessageScores> {
		const digests = codeDigests.get(subject);
		const scores: PlannedScore[] = await Promise.all(
			subject.graders.map(async named => {
				const digested = named.grader.cache ? await digests.get(named) : null;
				return {
					kind: 'check',
					digest: digested?.digest ?? null,
					schema: SCORE,
					needsPriorWorkspace: named.grader.check.sources.some(needsPriorWorkspace),
					named,
				} satisfies PlannedCheck;
			}),
		);
		for (const judge of subject.judges) {
			const { digest, ballot, schema } = judgeDigests.get(judge);
			scores.push({
				kind: 'judge',
				digest,
				ballot,
				schema,
				needsPriorWorkspace: true,
				judge,
			});
		}
		return { scores, blocking: scores.filter(score => blocks(score)) };
	}
}

export function blocks(score: PlannedScore) {
	switch (score.kind) {
		case 'check':
			return score.named.grader.blockOnFailure;
		case 'judge':
			return score.judge.frontMatter.blockOnFailure;
	}
}

/** The Graders of one Case that a Session needs. */
export interface Grading extends CaseGraders {
	/** The Case that owns the Graders and their digests. */
	readonly subject: Case;
}

/** The last message scores the Run. An earlier one needs only the Graders that can end the conversation. */
export function gradingOf(messages: readonly Case[], subject: Case): Grading {
	const { graders, judges } = subject;
	return messages.at(-1) === subject
		? { subject, graders, judges }
		: {
				subject,
				graders: graders.filter(({ grader }) => grader.blockOnFailure),
				judges: judges.filter(({ frontMatter }) => frontMatter.blockOnFailure),
			};
}

function needsPriorWorkspace({ kind }: EvidenceSource) {
	switch (kind) {
		case 'workspace':
		case 'start':
		case 'end':
			return true;
		case 'trace':
		case 'runtime':
		case 'initial':
		case 'changes':
		case 'database':
		case 'databases':
			return false;
	}
}
