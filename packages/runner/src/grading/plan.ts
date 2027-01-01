import type { CheckScore } from '@ascendo/reporter';
import type { z } from 'zod';

import type { Judge, NamedGrader } from '#suite/discover/index.ts';

import type { DigestedJudge, StoredJudgement } from './judge.ts';

/** One score of a Session: where the Store keeps it and what a fresh one needs. */
interface PlannedValue<Value> {
	readonly schema: z.ZodType<Value>;
	/** A fresh one reads a Workspace that the Evidence of the earlier messages rebuilds. */
	readonly needsPriorWorkspace: boolean;
}

export interface PlannedCheck extends PlannedValue<CheckScore> {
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
