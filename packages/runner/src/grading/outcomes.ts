import { tally, type GraderOutcome } from '@ascendo/reporter';

import type { Store, StoredRecord } from '#store/index.ts';
import { gradersOf, type CaseGraders } from '#suite/discover/index.ts';

import type { JudgeSession, StoredJudgement } from './judge.ts';
import type { PlannedCheck, PlannedJudge, PlannedScore } from './plan.ts';
import type { Score } from './score.ts';

/** A planned score with its value. */
export type Scored = ScoredCheck | ScoredJudge;

interface ScoredCheck {
	readonly kind: 'check';
	readonly plan: PlannedCheck;
	readonly value: Score;
	/** It came from the Store. */
	readonly reused: boolean;
}

interface ScoredJudge {
	readonly kind: 'judge';
	readonly plan: PlannedJudge;
	readonly value: StoredJudgement;
	readonly reused: boolean;
}

/** The grades of one Session with the Votes behind them. */
export interface SessionGrades {
	readonly graders: readonly GraderOutcome[];
	readonly judgeSessions: readonly JudgeSession[];
	readonly judgeVersions: readonly string[];
}

/** Absent when the Store lacks the score. */
export async function readScored(
	store: Pick<Store, 'readScore'>,
	reply: StoredRecord,
	plan: PlannedScore,
): Promise<Scored | undefined> {
	switch (plan.kind) {
		case 'check': {
			const value = await store.readScore(reply, plan);
			if (typeof value !== 'undefined') return { kind: 'check', plan, value, reused: true };
			break;
		}
		case 'judge': {
			const value = await store.readScore(reply, plan);
			if (typeof value !== 'undefined') return { kind: 'judge', plan, value, reused: true };
		}
	}
}

/** The current settings of the Case apply even when the Store supplied the value. */
export function gradesOf(scores: Iterable<Scored>) {
	const graders: GraderOutcome[] = [];
	const judgeSessions: JudgeSession[] = [];
	const judgeVersions: string[] = [];
	for (const { kind, plan, value, reused } of scores) {
		switch (kind) {
			case 'check': {
				const {
					id,
					grader: { weight, zeroOnFailure },
				} = plan.named;
				graders.push({ kind, id, ...value, reused, weight, zeroOnFailure });
				break;
			}
			case 'judge': {
				const {
					id,
					frontMatter: { weight, zeroOnFailure },
				} = plan.judge;
				const { verdicts, sessions, version } = value;
				const majority = tally(verdicts);
				graders.push({
					kind,
					id,
					value: majority,
					score: Number(majority === true),
					votes: verdicts,
					reused,
					weight,
					zeroOnFailure,
				});
				judgeSessions.push(...sessions);
				judgeVersions.push(version);
			}
		}
	}
	return { graders, judgeSessions, judgeVersions } satisfies SessionGrades;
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
