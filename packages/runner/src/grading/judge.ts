/// <reference types="./text.d.ts" />

import { Memo } from '@ascendo/adapter/memo';
import type { AdapterSettings } from '@ascendo/core';
import { VoteVerdict as Verdict } from '@ascendo/reporter';
import type { Except } from 'type-fest';
import { z } from 'zod';

import { digestValue } from '#digest.ts';
import { SessionDescription } from '#session/index.ts';
import type { Judge } from '#suite/discover/index.ts';
import type { HarnessSettings } from '#suite/settings.ts';

import { NORMALIZATION_VERSION } from './digest.ts';
import { REFERENCE } from './reference/index.ts';
import SYSTEM_PROMPT from './system.md' with { type: 'text' };

export { SYSTEM_PROMPT };

const JUDGE_RENDERING = 8;

export interface Vote {
	readonly judge: string;
	readonly vote: number;
}

export type StoredJudgement = z.infer<typeof StoredJudgement>;
/** The votes of one judge before the vote rule, its weight, and failure settings apply. */
export const StoredJudgement = z.strictObject({
	/** The version of the judge harness that cast the votes. */
	version: z.string(),
	verdicts: z.array(Verdict),
	sessions: z.array(
		z.strictObject({ judge: z.string(), vote: z.number(), session: SessionDescription }),
	),
}) satisfies z.ZodType<Judged>;

export function scrubJudgement(
	{ version, verdicts, sessions }: StoredJudgement,
	scrub: (text: string) => string,
) {
	return {
		version,
		verdicts: verdicts.map(({ verdict, rationale }) => ({
			verdict,
			rationale: scrub(rationale),
		})),
		sessions: sessions.map(({ judge, vote, session }) => ({
			judge,
			vote,
			session: { ...session, errors: session.errors.map(error => scrub(error)) },
		})),
	};
}

/** The verdicts, not their tally, so that a change of the vote rule applies to stored votes. */
export interface Judged {
	readonly verdicts: readonly Verdict[];
	readonly sessions: readonly JudgeSession[];
}

export interface JudgeSession extends Vote {
	readonly session: SessionDescription;
}

export interface Ballot {
	/** The ID of the Judge. */
	readonly id: string;
	readonly prompt: string;
	/** The effective settings of every Vote for this Judge. */
	readonly settings: AdapterSettings;
	readonly votes: number;
	/** Each Vote writes `<vote>.retry-<n>.jsonl`. The initial Session uses `0`. */
	readonly logs: string;
}

/** A Judge with where the Store keeps its Votes and what casts new ones. */
export interface DigestedJudge {
	readonly digest: string;
	readonly schema: z.ZodType<StoredJudgement>;
	readonly ballot: Except<Ballot, 'logs'>;
}

export type JudgeDigests = ReturnType<typeof judgeDigests>;

/** Each Harness resolves the same Judge independently for both the Pin and its Votes. */
export function judgeDigests(harness: HarnessSettings) {
	const context = digestValue({
		rendering: JUDGE_RENDERING,
		reference: REFERENCE,
		normalization: NORMALIZATION_VERSION,
		instructions: SYSTEM_PROMPT,
		harness: harness.harness,
		runtime: harness.runtime,
	});
	return new Memo(({ id, rubric, frontMatter, overrides }: Judge) => {
		const section = overrides.get(harness.harness);
		const ballot = {
			id,
			prompt: `<grading_criteria>\n\n${rubric}\n\n</grading_criteria>`,
			settings:
				typeof section === 'undefined'
					? harness.settings
					: { ...harness.settings, ...section },
			votes: frontMatter.votes,
		};
		const schema = StoredJudgement.transform((value, { issues }) => {
			const { verdicts, sessions } = value;
			if (
				verdicts.length === ballot.votes &&
				sessions.length === ballot.votes &&
				sessions.every(({ judge, vote }, index) => judge === id && vote === index + 1)
			) {
				return value;
			}
			issues.push({
				code: 'custom',
				input: value,
				message: 'The stored Votes do not match the Judge.',
			});
			return z.NEVER;
		});
		return {
			ballot,
			schema,
			digest: digestValue({ context, ...ballot }),
		} satisfies DigestedJudge;
	});
}

/** A strict majority of PASS votes passes, so that a tie fails. */
export function tally(verdicts: readonly Verdict[]) {
	const { length: passes } = verdicts.filter(({ verdict }) => verdict === 'PASS');
	return passes * 2 > verdicts.length ? 1 : 0;
}
