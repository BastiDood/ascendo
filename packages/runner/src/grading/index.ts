import type { EvidenceSource } from '@ascendo/core';
import type { NonEmptyTuple } from 'type-fest';
import type { z } from 'zod';

import type { Case, CaseGraders, Judge, NamedGrader } from '#suite/discover/index.ts';

import type { CodeDigests } from './digest.ts';
import {
	scrubJudgement,
	StoredJudgement,
	tally,
	type Ballot,
	type DigestedJudge,
	type Judged,
	type JudgeDigests,
	type JudgeSession,
	type Vote,
} from './judge.ts';
import { SCORE, scrubScore, type Score } from './score.ts';

export { codeDigests, graderSources, type CodeDigests } from './digest.ts';
export { judgeDigests, SYSTEM_PROMPT, type JudgeDigests } from './judge.ts';
export { renderSession } from './reference/index.ts';
export { scrubJudgement, scrubScore, StoredJudgement, tally };
export type { Ballot, Judged, JudgeSession, Score, Vote };

/** The digests of the Graders for one Harness. The Votes come from its judge harness. */
export interface GraderDigests {
	readonly codeDigests: CodeDigests;
	readonly judgeDigests: JudgeDigests;
}

/** One score of a Session: where the Store keeps it and what a fresh one needs. */
interface PlannedValue<Value> {
	readonly schema: z.ZodType<Value>;
	/** A fresh one reads a Workspace that the Evidence of the earlier messages rebuilds. */
	readonly needsPriorWorkspace: boolean;
}

export interface PlannedCheck extends PlannedValue<Score> {
	readonly kind: 'check';
	/** Null for a Code Grader that runs on every Invocation. */
	readonly digest: string | null;
	readonly named: NamedGrader;
}

export interface PlannedJudge extends PlannedValue<StoredJudgement> {
	readonly kind: 'judge';
	readonly digest: string;
	readonly judge: Judge;
	readonly ballot: DigestedJudge['ballot'];
}

export type PlannedScore = PlannedCheck | PlannedJudge;

interface GradedMessage {
	readonly case: Case;
}

/** The scores that each message of a conversation needs from its reply. */
export async function planScores(
	{ codeDigests, judgeDigests }: GraderDigests,
	messages: Readonly<NonEmptyTuple<GradedMessage>>,
) {
	const [first, ...others] = messages;
	const subjects = messages.map(({ case: subject }) => subject);
	return await Promise.all([
		scoresOf(first),
		...others.map(async message => await scoresOf(message)),
	]);

	async function scoresOf({ case: subject }: GradedMessage): Promise<readonly PlannedScore[]> {
		const { graders, judges } = gradingOf(subjects, subject);
		const digests = codeDigests.get(subject);
		const checks = await Promise.all(
			graders.map(async named => {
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
		return [
			...checks,
			...judges.map(judge => {
				const { digest, ballot, schema } = judgeDigests.get(judge);
				return {
					kind: 'judge',
					digest,
					ballot,
					schema,
					needsPriorWorkspace: true,
					judge,
				} satisfies PlannedJudge;
			}),
		];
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
