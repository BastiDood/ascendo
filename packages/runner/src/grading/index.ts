import type { PathMap } from '@ascendo/adapter/locations';
import type { EvidenceSource } from '@ascendo/core';
import type { NonEmptyTuple } from 'type-fest';
import type { z } from 'zod';

import type { Invocation } from '#run/invocation.ts';
import { Store, type StoredEntry, type StoredEvidence } from '#store/index.ts';
import type { Case, CaseGraders, Judge, NamedGrader } from '#suite/discover/index.ts';
import type { KeyedMessage } from '#suite/keys.ts';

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
export { judgeDigests } from './judge.ts';
export { SCORE, scrubJudgement, scrubScore, StoredJudgement, tally };
export type { Ballot, DigestedJudge, Judged, JudgeDigests, JudgeSession, Score, Vote };

/** The Graders of one Case that a Session needs. */
interface OwnedGraders extends CaseGraders {
	/** The Case that owns the Graders and their digests. */
	readonly subject: Case;
}

export interface Grading extends OwnedGraders {
	/** Another message can follow. */
	readonly followed: boolean;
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

	/** The digest that names each score in the Store. */
	get digests() {
		return Iterator.concat(this.checks, this.judges)
			.map(({ digest }) => digest)
			.filter(digest => digest !== null);
	}

	/** Whether this machine has or can compute every score of the Session. */
	covers(entry: ScoredSession, earlier: readonly StoredEvidence[] | undefined) {
		return Iterator.concat(this.checks, this.judges).every(
			score =>
				typeof score.digestIn(entry) !== 'undefined' ||
				typeof score.evidenceOf(entry, earlier) !== 'undefined',
		);
	}
}

/** Whether the scores of the blocking Graders of one reply end the conversation. */
export function isBlocked(scores: Iterable<number>) {
	return Iterator.from(scores).some(score => score < 1);
}

/** One message of a conversation with what grades its reply. */
export interface Message extends KeyedMessage {
	/** The scores of the blocking Graders before the last message and of every Grader after it. */
	readonly scores: ScorePlan;
	/** Another message can follow. */
	readonly followed: boolean;
}

export async function prepareMessages(
	digests: Pick<Invocation, 'codeDigests' | 'judgeDigests'>,
	[first, ...others]: Readonly<NonEmptyTuple<KeyedMessage>>,
) {
	const messages = [first, ...others].map(({ case: subject }) => subject);
	return await Promise.all([
		prepare(first),
		...others.map(async message => await prepare(message)),
	]);

	async function prepare({ case: subject, key }: KeyedMessage) {
		const grading = gradingOf(messages, subject);
		const scores = await ScorePlan.create(digests, grading);
		return { case: subject, key, scores, followed: grading.followed } satisfies Message;
	}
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

export function messageAt(messages: readonly Message[], index: number) {
	const message = messages[index];
	if (typeof message === 'undefined') throw new TypeError(`No message \`${index}\`.`);
	return message;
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
