import { join } from 'node:path';

import type { PathMap } from '@ascendo/adapter/locations';
import { settleAll } from '@ascendo/adapter/settle';
import type { Scheduling } from '@ascendo/core/harness';
import type { JsonValue } from 'type-fest';
import type { z } from 'zod';

import { lastOf, type Replies } from '#attempts/index.ts';
import {
	scrubJudgement,
	type PlannedCheck,
	type PlannedJudge,
	type PlannedScore,
	type Scored,
} from '#grading/index.ts';
import { nameOf, sessionPathsOf, type SessionPaths } from '#run/conversation/homes.ts';
import { voteSteps } from '#run/conversation/priority.ts';
import type { Privacy, Redaction } from '#run/privacy/index.ts';
import type { Slots } from '#run/slots.ts';
import type { StartedJudge } from '#run/usage.ts';
import {
	WITHHELD,
	type LocalReply,
	type OpenChains,
	type StoredEvidence,
	type StoredReply,
} from '#store/index.ts';
import type { PlannedConversation } from '#suite/index.ts';

import {
	stopOnFailure,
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
export { FinalWorkspaces } from './workspaces/index.ts';
export { EvidencePool };

/** Only the holder of the lock writes scores. */
export type ScoreWriter = Pick<OpenChains, 'writeScore' | 'logsOf'>;

/** One reply with the scores that it lacks. */
export interface GradeRequest {
	readonly conversation: PlannedConversation;
	readonly subject: string;
	/** The replies of the Attempt up to the graded one. */
	readonly replies: Replies<StoredReply>;
	/** Length of the prefix that more than one group of Judges can read. */
	readonly sharedTurns: number;
	readonly missing: readonly PlannedScore[];
	/** Release follow-ups as soon as their Blocking Graders finish. */
	readonly onScore: (plan: PlannedScore, score: Scored | InvalidVoteError) => void;
	/** The Sessions and Votes that wait for these grades. */
	readonly downstream: number;
	readonly attempt: number | undefined;
}

/** Computes the scores that the Store lacks with the Code Graders and the Judges of one harness. */
export class ReplyGrader {
	readonly #failure: AbortController;
	readonly #judges: StartedJudge;
	readonly #order: Scheduling['votes'];
	readonly #slots: Slots;
	readonly #homes: string;
	readonly #transcripts: JudgeTranscripts;
	readonly #evidence: EvidencePool;
	readonly #privacy: Privacy;

	constructor({ judges, order, slots, homes, evidence, privacy, failure }: GraderParts) {
		this.#failure = failure;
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
		const { conversation, missing, downstream, attempt, onScore } = request;
		const { reply, earlier } = localReplyOf(request);
		const own: GradedReply =
			typeof attempt === 'undefined'
				? { kind: 'message', session: reply.id }
				: { kind: 'run', attempt };
		const run = { case: request.subject, condition: conversation.condition, reply: own };
		const paths = sessionPathsOf(join(this.#homes, nameOf(reply.id)), '+run');
		const target = {
			session: this.#evidence.session({ conversation, earlier, evidence: reply.evidence }),
			run,
			blocking:
				downstream > 0 && typeof attempt !== 'undefined'
					? { ...run, reply: { kind: 'message', session: reply.id } }
					: run,
			guard: stopOnFailure(this.#failure, this.#slots.signal),
			scores: new ScoreFiles(chains, reply, this.#privacy, paths),
			downstream,
			onScore,
			paths,
			logs: join(chains.logsOf(reply), '+votes'),
		} satisfies GradeTarget;

		if (missing.every(plan => plan.kind === 'check')) {
			await this.#runChecks(missing, target);
			return;
		}
		if (missing.every(plan => plan.kind === 'judge')) {
			await this.#castVotes(missing, target, request.sharedTurns);
			return;
		}

		const checks: PlannedCheck[] = [];
		const judges: PlannedJudge[] = [];
		for (const plan of missing) {
			if (plan.kind === 'check') checks.push(plan);
			else judges.push(plan);
		}

		await settleAll([
			this.#castVotes(judges, target, request.sharedTurns),
			this.#runChecks(checks, target),
		]);
	}

	/** Only as many Sessions as the machine runs in parallel hold their Transcript in memory. */
	async #runChecks(plans: readonly PlannedCheck[], target: GradeTarget) {
		const { session, run, scores, downstream, onScore, guard } = target;
		const priority = plans.some(({ named }) => named.grader.blockOnFailure) ? downstream : 0;
		await this.#evidence.use(session, priority, async evidence => {
			const checks = plans.values().map(async plan => {
				const { named, digest, schema } = plan;
				const { id, grader } = named;
				const score = await guard(
					withFailure(
						{
							...(grader.blockOnFailure ? target.blocking : run),
							kind: plan.kind,
							grader: id,
						},
						async () => await grader.check.evaluate(evidence),
					),
				);
				const value =
					digest === null
						? score
						: await guard(
								scores.write(
									{
										digest,
										schema,
										scrub: (result, scrub) => ({
											...result,
											rationale: scrub(result.rationale),
										}),
									},
									score,
								),
							);
				onScore(plan, { kind: 'check', plan, value, reused: false });
			});
			await settleAll(checks);
		});
	}

	/** A Vote never waits for a slot of the Code Graders. */
	async #castVotes(plans: readonly PlannedJudge[], target: GradeTarget, sharedTurns: number) {
		const { session, run, scores, paths, logs, onScore, guard } = target;
		const { signal } = this.#slots;
		await using resources = new AsyncDisposableStack();
		// Only one slot prepares the shared Evidence. The other Votes become ready together.
		let priority = 0;
		for (const { judge, ballot } of plans) {
			const after = judge.frontMatter.blockOnFailure ? target.downstream : 0;
			priority = Math.max(priority, after + voteSteps(ballot.votes, this.#order));
		}

		const prepared = this.#slots.run(
			priority,
			async () =>
				await prepareJudge(resources, {
					judges: this.#judges,
					paths,
					session,
					transcripts: this.#transcripts,
					sharedTurns,
				}),
		);
		await settleAll(
			plans.values().map(async plan => {
				const { digest, ballot, schema } = plan;
				let downstream = 0;
				let source = run;
				if (plan.judge.frontMatter.blockOnFailure) {
					({ downstream, blocking: source } = target);
				}

				const context = {
					...source,
					kind: plan.kind,
					grader: ballot.id,
				};
				const cast = await judge(
					{
						judges: this.#judges,
						order: this.#order,
						signal,
						prepared: await guard(
							withFailure(context, async () => await prepared, signal),
						),
						slot: async (remaining, vote) =>
							await this.#slots.vote(
								downstream + remaining,
								async () => await guard(withFailure(context, vote, signal)),
							),
					},
					{ ...ballot, logs: join(logs, digest) },
				);
				if (cast instanceof InvalidVoteError) {
					onScore(plan, cast);
					return;
				}

				const value = await guard(
					scores.write(
						{ digest, schema, scrub: scrubJudgement },
						{ version: this.#judges.version, ...cast },
					),
				);
				onScore(plan, { kind: 'judge', plan, value, reused: false });
			}),
		);
	}
}

interface GraderParts {
	readonly failure: AbortController;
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
	readonly guard: <Value>(task: Promise<Value>) => Promise<Value>;
	readonly onScore: GradeRequest['onScore'];
	readonly blocking: GradedRun;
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
	if (typeof evidence === 'undefined') throw new UnrecoverableScoreError(reply.id);

	const earlier: StoredEvidence[] = [];
	for (const previous of replies) {
		if (previous === reply) break;
		if (typeof previous.evidence === 'undefined') {
			if (missing.some(({ needsPriorWorkspace }) => needsPriorWorkspace)) {
				throw new UnrecoverableScoreError(reply.id);
			}
			break;
		}
		earlier.push(previous.evidence);
	}
	return {
		reply: { ...reply, evidence } satisfies LocalReply,
		earlier: earlier.length === replies.length - 1 ? earlier : null,
	};
}

interface ScoreEntry<Value, Parsed extends Value> {
	readonly digest: string;
	readonly schema: z.ZodType<Parsed>;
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
	async write<Value extends JsonValue, Parsed extends Value>(
		{ digest, schema, scrub }: ScoreEntry<Value, Parsed>,
		score: Value,
	) {
		const value = scrub(score, this.#redaction.scrub);
		const full = `${JSON.stringify(value)}\n`;
		const shared = `${JSON.stringify(scrub(value, () => WITHHELD))}\n`;
		await this.#chains.writeScore(this.#reply, { digest, shared, full });
		return schema.parse(JSON.parse(this.#restore(full)));
	}
}
