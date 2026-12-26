import type { EvidenceSource } from '@ascendo/core';
import type { z } from 'zod';

import { isBlocked } from './attempts/outcome.ts';
import { withEvidence } from './chain.ts';
import type { Case, CaseGraders, Judge, NamedGrader } from './discover/index.ts';
import {
	SCORE,
	tally,
	type DigestedJudge,
	type Score,
	type StoredJudgement,
} from './grade/index.ts';
import type { Invocation } from './invocation.ts';
import type { PathMap } from './paths/index.ts';
import { Store, type StoredEntry, type StoredEvidence } from './store.ts';

/** The Graders of one Case that a Session needs. */
interface OwnedGraders extends CaseGraders {
	/** The Case that owns the Graders and their digests. */
	readonly subject: Case;
}

export interface Grading extends OwnedGraders {
	/** Another message can follow. */
	readonly followed: boolean;
}

/** The last message scores the Run. An earlier one needs only the Graders that can end the conversation. */
export function gradingOf(messages: readonly Case[], subject: Case): Grading {
	const { graders, judges } = subject;
	return messages.at(-1) === subject
		? { subject, graders, judges, followed: false }
		: {
				subject,
				graders: graders.filter(({ grader }) => grader.blockOnFailure),
				judges: judges.filter(({ frontMatter }) => frontMatter.blockOnFailure),
				followed: true,
			};
}

type ScoredSession = Pick<StoredEntry, 'evidence' | 'scores'>;

/** One score of a Session: where the Store keeps it and what a fresh one needs. */
export class PlannedScore<Value, Digest extends string | null = string | null> {
	/** Null for a Code Grader that runs on every Invocation. */
	readonly digest: Digest;
	readonly schema: z.ZodType<Value>;
	/** It reads a Workspace that the Evidence of the earlier messages rebuilds. */
	readonly #needsPriorWorkspace: boolean;

	constructor(digest: Digest, schema: z.ZodType<Value>, needsPriorWorkspace: boolean) {
		this.digest = digest;
		this.schema = schema;
		this.#needsPriorWorkspace = needsPriorWorkspace;
	}

	/**
	 * What a fresh grade can use on this machine. Rebuilding the Workspace at the start or end of the
	 * Session also needs the Evidence of every earlier message.
	 */
	evidenceOf(
		{ evidence }: Pick<StoredEntry, 'evidence'>,
		earlier: readonly StoredEvidence[] | undefined,
	) {
		if (this.#needsPriorWorkspace && typeof earlier === 'undefined') return;
		return evidence;
	}

	/** Absent when the Store lists no such score or when its file is unreadable. */
	async read(entry: StoredEntry, restore: PathMap) {
		const digest = this.digestIn(entry);
		if (typeof digest === 'undefined') return;
		return await Store.readScore(entry, digest, this.schema, restore);
	}

	/** Absent when the Store lists no such score of the Session. */
	digestIn({ scores }: Pick<StoredEntry, 'scores'>) {
		if (this.digest !== null && scores.has(this.digest)) return this.digest;
	}
}

export class PlannedCheck extends PlannedScore<Score> {
	readonly named: NamedGrader;

	constructor(named: NamedGrader, digest: string | null) {
		const { sources } = named.grader.check;
		super(
			digest,
			SCORE,
			sources.some(source => needsPriorWorkspace(source)),
		);
		this.named = named;
	}
}

export class PlannedJudge extends PlannedScore<StoredJudgement, string> {
	readonly judge: Judge;
	readonly ballot: DigestedJudge['ballot'];

	constructor(judge: Judge, { digest, schema, ballot }: DigestedJudge) {
		super(digest, schema, true);
		this.judge = judge;
		this.ballot = ballot;
	}
}

/** Every score that one message needs from its Session. */
export class ScorePlan {
	readonly checks: readonly PlannedCheck[];
	readonly judges: readonly PlannedJudge[];

	constructor(checks: readonly PlannedCheck[], judges: readonly PlannedJudge[]) {
		this.checks = checks;
		this.judges = judges;
	}

	static async create(
		{ codeDigests, judgeDigests }: Pick<Invocation, 'codeDigests' | 'judgeDigests'>,
		{ subject, graders, judges }: OwnedGraders,
	) {
		const digests = codeDigests.get(subject);
		const checks = await Promise.all(
			graders.map(async named => {
				if (!named.grader.cache) return new PlannedCheck(named, null);

				const { digest } = await digests.get(named);
				return new PlannedCheck(named, digest);
			}),
		);
		return new ScorePlan(
			checks,
			judges.map(judge => new PlannedJudge(judge, judgeDigests.get(judge))),
		);
	}

	/** Whether this machine has or can compute every score of the Session. */
	covers(entry: ScoredSession, earlier: readonly StoredEvidence[] | undefined) {
		return Iterator.concat(this.checks, this.judges).every(
			score =>
				typeof score.digestIn(entry) !== 'undefined' ||
				typeof score.evidenceOf(entry, earlier) !== 'undefined',
		);
	}

	/** Whether a stored score of a blocking Grader ends the conversation at this reply. */
	async hasStoredBlock(entry: StoredEntry) {
		const scores = await Promise.all([
			...this.checks.map(async check => {
				const stored = await check.read(entry, text => text);
				return stored?.score;
			}),
			...this.judges.map(async judge => {
				const stored = await judge.read(entry, text => text);
				return typeof stored === 'undefined' ? stored : tally(stored.verdicts);
			}),
		]);
		return isBlocked(scores.filter(score => typeof score !== 'undefined'));
	}
}

interface PlannedMessage {
	readonly scores: ScorePlan;
}

/**
 * Whether this machine has or can compute every score that the Attempt needs. Nothing after a reply
 * that a stored score blocks needs one.
 */
export async function canScoreAll(
	attempt: readonly StoredEntry[],
	messages: readonly PlannedMessage[],
) {
	const missing = firstUnscored(attempt, messages);
	return typeof missing === 'undefined'
		? true
		: await hasBlocked(attempt, messages.slice(0, missing));
}

/** The index of the first answered message with a score that this machine neither has nor can compute. */
export function firstUnscored(
	attempt: readonly ScoredSession[],
	messages: readonly PlannedMessage[],
) {
	let earlier: readonly StoredEvidence[] | undefined = [];
	for (const [index, { scores }] of messages.entries()) {
		const entry = attempt[index];
		if (typeof entry === 'undefined') return;
		if (!scores.covers(entry, earlier)) return index;
		earlier = withEvidence(earlier, entry);
	}
}

/** Whether a stored score ends the Attempt at one of the earlier `messages`. */
export async function hasBlocked(
	attempt: readonly StoredEntry[],
	messages: readonly PlannedMessage[],
) {
	const blocked = await Promise.all(
		messages.map(async ({ scores }, index) => {
			const entry = attempt[index];
			return typeof entry === 'undefined' ? false : await scores.hasStoredBlock(entry);
		}),
	);
	return blocked.includes(true);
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
