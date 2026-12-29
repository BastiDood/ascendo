import PQueue from 'p-queue';
import type { NonEmptyTuple } from 'type-fest';

import { lastOf, type Gate, type Replies } from '#attempts/index.ts';
import {
	gradesOf,
	readScored,
	type MessageScores,
	type PlannedScore,
	type Scored,
} from '#grading/index.ts';
import type { Store, StoredReply } from '#store/index.ts';
import type { PlannedConversation, PlannedMessage } from '#suite/index.ts';

import {
	InvalidVoteError,
	type GradeRequest,
	type ReplyGrader,
	type ScoreWriter,
} from './grade/index.ts';
import type { StartStates } from './starts.ts';

export interface GradingParts {
	readonly store: Pick<Store, 'readScore'>;
	readonly grader: Pick<ReplyGrader, 'grade'>;
	readonly starts: Pick<StartStates, 'workspace'>;
}

/** One reply with everything that its Attempt answered before. */
export interface GradedReply {
	readonly message: PlannedMessage;
	readonly replies: Replies<StoredReply>;
	/** The Sessions and Votes that wait for the grades. */
	readonly downstream: number;
	/** What a failure names. */
	readonly label: GradeRequest['reply'];
}

/** What this Invocation knows of the scores of one reply. */
interface KnownScores {
	readonly scored: Map<PlannedScore, Scored | InvalidVoteError>;
	/** The Votes on one reply share a directory. A second request thus waits for the first one. */
	readonly requests: PQueue;
}

/** The grades of the replies of one conversation. Each Grader runs at most once on a reply. */
export class ConversationGrades {
	/** Where each checked reply leaves its Attempt by the ID of its Session. */
	readonly gates: ReadonlyMap<string, Gate>;
	readonly #gates = new Map<string, Gate>();
	readonly #known = new Map<string, KnownScores>();
	readonly #planned: PlannedConversation;
	/** The scores that each message needs by its index. */
	readonly #messages: Readonly<NonEmptyTuple<MessageScores>>;
	readonly #parts: GradingParts;

	constructor(
		planned: PlannedConversation,
		messages: Readonly<NonEmptyTuple<MessageScores>>,
		parts: GradingParts,
	) {
		this.gates = this.#gates;
		this.#planned = planned;
		this.#messages = messages;
		this.#parts = parts;
	}

	/** Runs the Blocking Graders on the last of `replies`. */
	async check(chains: ScoreWriter, reply: GradedReply) {
		const { id } = lastOf(reply.replies);
		const known = this.#gates.get(id);
		if (typeof known !== 'undefined') return known;

		const result = await this.checked(chains, reply);
		let gate: Gate;
		if (result instanceof InvalidVoteError) gate = result;
		else gate = result.graders.some(({ score }) => score < 1) ? 'blocked' : 'open';
		this.#gates.set(id, gate);
		return gate;
	}

	/** The grades of the Blocking Graders on the last of `replies`. */
	async checked(chains: ScoreWriter, reply: GradedReply) {
		const { blocking } = this.#scoresOf(reply.message);
		return await this.#grade(chains, reply, blocking);
	}

	/** Runs every Grader of the Case on the last of `replies`. */
	async grade(chains: ScoreWriter, reply: GradedReply) {
		const { scores } = this.#scoresOf(reply.message);
		return await this.#grade(chains, reply, scores);
	}

	#scoresOf({ path }: Pick<PlannedMessage, 'path'>) {
		const index = lastOf(path);
		const scores = this.#messages[index];
		if (typeof scores === 'undefined') throw new TypeError(`No message \`${index}\`.`);
		return scores;
	}

	async #grade(chains: ScoreWriter, request: GradedReply, plans: readonly PlannedScore[]) {
		const { id } = lastOf(request.replies);
		const { scored, requests } = this.#known.getOrInsertComputed(id, () => ({
			scored: new Map<PlannedScore, Scored | InvalidVoteError>(),
			requests: new PQueue({ concurrency: 1 }),
		}));
		if (!plans.every(plan => scored.has(plan))) {
			await requests.add(async () => {
				await this.#complete(chains, request, plans, scored);
			});
		}

		const values: Scored[] = [];
		for (const plan of plans) {
			const known = scored.get(plan);
			if (typeof known === 'undefined') throw new TypeError('A planned score has no value.');
			if (known instanceof InvalidVoteError) return known;
			values.push(known);
		}
		return gradesOf(values);
	}

	/** Reads the scores that are not known yet and computes those that the Store lacks. */
	async #complete(
		chains: ScoreWriter,
		{ message, replies, downstream, label }: GradedReply,
		plans: Iterable<PlannedScore>,
		scored: Map<PlannedScore, Scored | InvalidVoteError>,
	) {
		const { store, grader, starts } = this.#parts;
		const reply = lastOf(replies);
		const missing: PlannedScore[] = [];
		await Promise.all(
			Iterator.from(plans)
				.filter(plan => !scored.has(plan))
				.map(async plan => {
					const stored = await readScored(store, reply, plan);
					if (typeof stored === 'undefined') missing.push(plan);
					else scored.set(plan, stored);
				}),
		);
		if (missing.length === 0) return;

		const {
			condition,
			start,
			messages: [root, ...others],
		} = this.#planned;
		// A Vote can wait for its slot. An edit in the meantime must not change what it reads.
		await starts.workspace(start);
		const fresh = await grader.grade(chains, {
			conversation: {
				condition,
				start,
				messages: [root, ...others.filter((_, index) => message.path.includes(index + 1))],
			},
			replies,
			missing,
			downstream,
			reply: label,
		});
		for (const [plan, score] of fresh) scored.set(plan, score);
	}
}
