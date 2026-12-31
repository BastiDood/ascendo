import { join } from 'node:path';

import type { PathMap } from '@ascendo/adapter/locations';
import { once, settledValue } from '@ascendo/adapter/settle';
import type { Scheduling } from '@ascendo/core/harness';
import type { JsonValue } from 'type-fest';
import type { z } from 'zod';

import { lastOf, type Replies } from '#attempts/index.ts';
import {
	scrubJudgement,
	scrubScore,
	type PlannedCheck,
	type PlannedJudge,
	type PlannedScore,
	type Scored,
} from '#grading/index.ts';
import { nameOf, sessionPathsOf, type SessionPaths } from '#run/conversation/homes.ts';
import type { Privacy, Redaction } from '#run/privacy/index.ts';
import type { Slots } from '#run/slots.ts';
import type { StartedJudge } from '#run/usage.ts';
import { WITHHELD, type LocalReply, type OpenChains, type StoredReply } from '#store/index.ts';
import type { PlannedConversation } from '#suite/index.ts';

import {
	GraderError,
	UnrecoverableScoreError,
	withFailure,
	type GradedReply,
	type GradedRun,
} from './errors.ts';
import { EvidencePool } from './evidence.ts';
import { judge, JudgeTranscripts, prepareJudge } from './judge/index.ts';
import { InvalidVoteError } from './judge/votes.ts';
import type { GradedSession } from './session.ts';

export { InvalidVoteError };
export { longestJudge } from './judge/votes.ts';
export { FinalWorkspaces } from './workspaces/index.ts';
export { EvidencePool };

/** Only the holder of the lock writes scores. */
export type ScoreWriter = Pick<OpenChains, 'writeScore' | 'logsOf'>;

/** The messages of one Attempt up to that of the graded reply. */
export type GradedConversation = Pick<PlannedConversation, 'condition' | 'start' | 'messages'>;

/** One reply with the scores that it lacks. */
export interface GradeRequest {
	readonly conversation: GradedConversation;
	/** The replies of the Attempt up to the graded one. */
	readonly replies: Replies<StoredReply>;
	/** Length of the prefix that more than one group of Judges can read. */
	readonly sharedTurns: number;
	readonly missing: readonly PlannedScore[];
	/** The Sessions and Votes that wait for these grades. */
	readonly downstream: number;
	/** What a failure names. */
	readonly reply: GradedReply;
}

/** Computes the scores that the Store lacks with the Code Graders and the Judges of one harness. */
export class ReplyGrader {
	readonly #judges: StartedJudge;
	readonly #order: Scheduling['votes'];
	readonly #slots: Slots;
	readonly #homes: string;
	readonly #transcripts: JudgeTranscripts;
	readonly #evidence: EvidencePool;
	readonly #privacy: Privacy;

	constructor({ judges, order, slots, homes, evidence, privacy }: GraderParts) {
		this.#judges = judges;
		this.#order = order;
		this.#slots = slots;
		this.#homes = homes;
		this.#transcripts = new JudgeTranscripts(join(homes, '+transcripts'), evidence.restore);
		this.#evidence = evidence;
		this.#privacy = privacy;
	}

	/**
	 * Grades one reply. Each Judge and each Code Grader has a score of its own, so that an edit of one
	 * grades with no other one again.
	 */
	async grade(chains: ScoreWriter, request: GradeRequest) {
		const { conversation, missing, downstream, reply: graded } = request;
		const { reply, index, earlier } = localReplyOf(request);
		const { case: subject } = conversation.messages[index] ?? {};
		if (typeof subject === 'undefined') throw new TypeError(`No message \`${index}\`.`);

		const paths = sessionPathsOf(join(this.#homes, nameOf(reply.id)), '+run');
		const target = {
			session: this.#evidence.session({ conversation, earlier, evidence: reply.evidence }),
			run: { case: subject.id, condition: conversation.condition, reply: graded },
			scores: new ScoreFiles(chains, reply, this.#privacy, paths),
			downstream,
			paths,
			logs: join(chains.logsOf(reply), '+votes'),
		} satisfies GradeTarget;

		const checks: PlannedCheck[] = [];
		const judges: PlannedJudge[] = [];
		for (const plan of missing) {
			if (plan.kind === 'check') checks.push(plan);
			else judges.push(plan);
		}

		const [judged, checked] = await Promise.allSettled([
			this.#castVotes(judges, target, request.sharedTurns),
			this.#runChecks(checks, target),
		]);
		const { values, errors: checkErrors } = settledValue(checked);
		const { values: votes, errors: judgeErrors } = settledValue(judged);
		throwFailures([...checkErrors, ...judgeErrors]);
		return new Map<PlannedScore, Scored | InvalidVoteError>(
			[...values, ...votes].map(scored => [
				scored.plan,
				'invalid' in scored ? scored.invalid : scored,
			]),
		);
	}

	/** Only as many Sessions as the machine runs in parallel hold their Transcript in memory. */
	async #runChecks(
		plans: readonly PlannedCheck[],
		target: Pick<GradeTarget, 'session' | 'run' | 'scores' | 'downstream'>,
	) {
		if (plans.length === 0) return NONE;

		const { session, run, scores, downstream } = target;
		return await this.#evidence.use(session, downstream, async evidence => {
			const checks = plans.map(async plan => {
				const { named, digest, schema } = plan;
				const { id, grader } = named;
				const score = await withFailure(
					{ ...run, kind: plan.kind, grader: id },
					async () => {
						const { value, rationale } = await grader.check.evaluate(evidence);
						return { value, score: Number(value), rationale };
					},
				);
				const value =
					digest === null
						? score
						: await scores.write({ digest, schema, scrub: scrubScore }, score);
				return { kind: 'check', plan, value, reused: false } as const;
			});
			return await collectGrades(checks);
		});
	}

	/** A Vote never waits for a slot of the Code Graders. */
	async #castVotes(plans: readonly PlannedJudge[], target: GradeTarget, sharedTurns: number) {
		if (plans.length === 0) return NONE;

		const { session, run, scores, downstream, paths, logs } = target;
		const { signal } = this.#slots;
		await using resources = new AsyncDisposableStack();
		// The first Vote that gets a slot prepares the Judges.
		const prepare = once(
			async () =>
				await prepareJudge(resources, {
					judges: this.#judges,
					paths,
					session,
					transcripts: this.#transcripts,
					sharedTurns,
				}),
		);
		return await collectGrades(
			plans.map(async plan => {
				const { digest, ballot, schema } = plan;
				const cast = await withFailure(
					{ ...run, kind: plan.kind, grader: ballot.id },
					async () =>
						await judge(
							{
								judges: this.#judges,
								order: this.#order,
								signal,
								prepare,
								slot: async (remaining, vote) =>
									await this.#slots.vote(downstream + remaining, vote),
							},
							{ ...ballot, logs: join(logs, digest) },
						),
					signal,
				);
				if (cast instanceof InvalidVoteError) return { plan, invalid: cast };

				const value = await scores.write(
					{ digest, schema, scrub: scrubJudgement },
					{ version: this.#judges.version, ...cast },
				);
				return { kind: 'judge', plan, value, reused: false } as const;
			}),
		);
	}
}

interface GraderParts {
	readonly judges: StartedJudge;
	/** How the Votes of one Judge wait for each other. */
	readonly order: Scheduling['votes'];
	readonly slots: Slots;
	/** Holds the directories that the Votes on one Session share. */
	readonly homes: string;
	readonly evidence: EvidencePool;
	/** Hides the paths as the judge harness spells them. */
	readonly privacy: Privacy;
}

interface GradeTarget {
	readonly session: GradedSession;
	readonly run: GradedRun;
	readonly scores: ScoreFiles;
	readonly downstream: number;
	readonly paths: SessionPaths;
	/** The directory of the logs of its Votes. */
	readonly logs: string;
}

/** A listed score can be unreadable. The decision then counted on it. */
function localReplyOf({ replies, missing }: Pick<GradeRequest, 'replies' | 'missing'>) {
	const reply = lastOf(replies);
	const { evidence } = reply;
	const before = replies.slice(0, -1).map(({ evidence }) => evidence);
	const earlier = before.filter(evidence => typeof evidence !== 'undefined');
	const isComplete = earlier.length === before.length;
	if (
		typeof evidence === 'undefined' ||
		(!isComplete && missing.some(({ needsPriorWorkspace }) => needsPriorWorkspace))
	) {
		throw new UnrecoverableScoreError(reply.id);
	}
	return {
		reply: { ...reply, evidence } satisfies LocalReply,
		index: before.length,
		earlier: isComplete ? earlier : null,
	};
}

interface ScoreEntry<Value> {
	readonly digest: string;
	readonly schema: z.ZodType<Value>;
	/** Applies the map to each text that a grader or a model wrote. */
	readonly scrub: (value: Value, map: PathMap) => Value;
}

/** The scores of one Session in the Store. All of them name the same directories. */
class ScoreFiles {
	readonly #chains: ScoreWriter;
	readonly #reply: LocalReply;
	readonly #restore: PathMap;
	readonly #redaction: Pick<Redaction, 'scrub'>;

	constructor(
		chains: ScoreWriter,
		reply: LocalReply,
		privacy: Pick<Privacy, 'restore' | 'redaction'>,
		paths: SessionPaths,
	) {
		this.#chains = chains;
		this.#reply = reply;
		this.#restore = privacy.restore;
		this.#redaction = privacy.redaction(paths, []);
	}

	/** Returns the value as a later Invocation reads it. */
	async write<Value extends JsonValue>(
		{ digest, schema, scrub }: ScoreEntry<Value>,
		score: Value,
	) {
		const value = scrub(score, this.#redaction.scrub);
		const full = `${JSON.stringify(value)}\n`;
		const shared = `${JSON.stringify(scrub(value, () => WITHHELD))}\n`;
		await this.#chains.writeScore(this.#reply, { digest, shared, full });
		return schema.parse(JSON.parse(this.#restore(full)));
	}
}

const NONE = { values: [], errors: [] } as const;

/** Keep each Grader failure. Cancellation and infrastructure failures propagate. */
async function collectGrades<T>(tasks: Iterable<Promise<T>>) {
	const values: T[] = [];
	const errors: GraderError[] = [];
	const settled = await Promise.allSettled(tasks);
	for (const result of settled) {
		if (result.status === 'fulfilled') {
			values.push(result.value);
		} else {
			const error: unknown = result.reason;
			if (!(error instanceof GraderError)) throw error;
			errors.push(error);
		}
	}
	return { values, errors };
}

/** A Grader exception stops the Invocation. */
function throwFailures(errors: readonly GraderError[]) {
	const [error, ...others] = errors;
	if (typeof error === 'undefined') return;
	throw others.length === 0
		? error
		: new AggregateError(errors, `${errors.length} Graders of one Run failed.`);
}
