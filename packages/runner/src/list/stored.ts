import { settleAll } from '@ascendo/adapter/settle';

import {
	gateOf,
	lastOf,
	messageFacts,
	requestsFor,
	Resolver,
	reusableAttempts,
	wantedRuns,
	type Attempt,
	type ConversationFacts,
	type Gate,
} from '#attempts/index.ts';
import {
	gradesOf,
	planScores,
	readScored,
	type GraderDigests,
	type MessageScores,
	type PlannedScore,
	type Scored,
	type SessionGrades,
} from '#grading/index.ts';
import { scoreRun, type ReadRun } from '#score/index.ts';
import type { Store, StoredRecord } from '#store/index.ts';
import type { PlannedConversation } from '#suite/index.ts';

type ReadStore = Pick<Store, 'readChain' | 'readBlocked' | 'readScore' | 'readResume'>;

interface StoredParts {
	readonly store: ReadStore;
	readonly graders: GraderDigests;
	/** The current version of the harness. */
	readonly version: string;
}

type Facts = ConversationFacts<StoredRecord>;

/** What the Store alone tells about one wanted Run. */
export type ListedRun = StoredRun | MissingRun;

/** The Store holds every reply and every score that decides it. */
interface StoredRun {
	readonly lacks: 'nothing';
	readonly run: ReadRun;
}

/** `asc run` sends a message or runs a Grader before the Run has a result. */
interface MissingRun {
	readonly lacks: 'session' | 'score';
	readonly run: Pick<ReadRun, 'case' | 'condition' | 'attempt'>;
}

/** The scores of one reply that the Store holds. */
interface StoredScores {
	readonly graders: SessionGrades['graders'];
	readonly isComplete: boolean;
}

/** The Runs of one conversation as far as the Store tells them. */
export class StoredConversation {
	readonly #planned: PlannedConversation;
	readonly #store: ReadStore;
	readonly #scores: readonly MessageScores[];
	readonly #resolver: Resolver<StoredRecord>;
	/** The stored scores by their plan and the ID of the Session. The Store stays as it was read. */
	readonly #read = new Map<PlannedScore, Map<string, Promise<Scored | undefined>>>();
	/** The Sessions whose Blocking Graders still have to run. No stored score blocks them. */
	readonly #unchecked = new Set<string>();

	private constructor(
		planned: PlannedConversation,
		{ store, version }: Pick<StoredParts, 'store' | 'version'>,
		{ scores, messages }: ReadMessages,
	) {
		const gates = new Map<string, Gate>();
		const resumable = new Map<string, boolean>();
		const facts = {
			messages,
			attempts: reusableAttempts(messages, planned.digests),
			digests: planned.digests,
			gates,
			resumable,
			own: new Set<string>(),
		} satisfies Facts;
		this.#planned = planned;
		this.#store = store;
		this.#scores = scores;
		this.#resolver = new Resolver(() => facts, {
			async resume(reply) {
				const data = await store.readResume(reply, { version });
				resumable.set(reply.id, typeof data !== 'undefined');
			},
			/** A missing score blocks nothing. The listing then counts a Case that lacks the next message. */
			gate: async (index, replies) => {
				const reply = lastOf(replies);
				const { blocking } = this.#scoresAt(index);
				const { graders, isComplete } = await this.#scoresOf(reply, blocking);
				const message = planned.messages[index];
				if (typeof message === 'undefined') {
					throw new TypeError('Missing prerequisite message.');
				}

				const gate = gateOf(message.case.id, reply.id, replies.length - 1, graders);
				gates.set(reply.id, gate);
				if (gate !== 'blocked' && !isComplete) this.#unchecked.add(reply.id);
			},
		});
	}

	/** The exclusive lock of the checkout keeps the Store as it was read. */
	static async read(planned: PlannedConversation, parts: StoredParts) {
		const { store, graders } = parts;
		const { messages } = planned;
		const scores = await planScores(graders, messages);
		const [first, ...others] = scores;
		return new StoredConversation(planned, parts, {
			scores,
			messages: await Promise.all([
				factsAt(first, 0),
				...others.map(async (needed, index) => await factsAt(needed, index + 1)),
			]),
		});

		async function factsAt(needed: MessageScores, index: number) {
			const message = messages[index];
			if (typeof message === 'undefined') throw new TypeError(`No message \`${index}\`.`);

			const { key } = message;
			const [chain, blocked] = await Promise.all([
				store.readChain(key),
				store.readBlocked(key),
			]);
			return messageFacts<StoredRecord>(message, needed, { chain, blocked }, planned.digests);
		}
	}

	/** The Runs that `wanted` asks for by the ID of the Case. */
	async runs(wanted: ReadonlyMap<string, number>) {
		const { chosen } = await this.#resolver.resolve(
			requestsFor(this.#planned.messages, wanted),
		);
		return await settleAll(
			wantedRuns(chosen).map(
				async ({ index, number, attempt }) => await this.#runOf(index, number, attempt),
			),
		);
	}

	async #runOf(
		index: number,
		attempt: number,
		stored: Attempt<StoredRecord> | undefined,
	): Promise<ListedRun> {
		const message = this.#planned.messages[index];
		if (typeof message === 'undefined') throw new TypeError(`No message \`${index}\`.`);

		const run = { case: message.case.id, condition: this.#planned.condition, attempt };

		if (typeof stored === 'undefined') return { lacks: 'session', run };

		const { standing, replies } = await this.#resolver.endFor(index, stored);
		if (typeof standing === 'object') {
			return !('prerequisite' in standing) ||
				replies.some(({ id }) => this.#unchecked.has(id))
				? { lacks: 'score', run }
				: {
						lacks: 'nothing',
						run: {
							...run,
							status: 'interrupted',
							reason: 'prerequisite',
							prerequisite: standing.prerequisite,
						},
					};
		}
		switch (standing) {
			case 'open':
				return { lacks: 'session', run };
			case 'blocked':
			case 'errored':
				return { lacks: 'nothing', run: { ...run, status: standing } };
			case 'completed': {
				// A new score of an earlier reply can still block the Attempt.
				if (replies.some(({ id }) => this.#unchecked.has(id))) {
					return { lacks: 'score', run };
				}

				const { scores } = this.#scoresAt(index);
				const { graders, isComplete } = await this.#scoresOf(lastOf(replies), scores);
				if (!isComplete) return { lacks: 'score', run };

				const { score, scoreUpper } = scoreRun(graders);
				return {
					lacks: 'nothing',
					run: { ...run, status: 'completed', score, scoreUpper },
				};
			}
		}
	}

	#scoresAt(index: number) {
		const scores = this.#scores[index];
		if (typeof scores === 'undefined') throw new TypeError(`No message \`${index}\`.`);
		return scores;
	}

	async #scoresOf(reply: StoredRecord, plans: readonly PlannedScore[]): Promise<StoredScores> {
		const read = await Promise.all(
			plans.map(
				async plan =>
					await this.#read
						.getOrInsertComputed(
							plan,
							() => new Map<string, Promise<Scored | undefined>>(),
						)
						.getOrInsertComputed(
							reply.id,
							async () => await readScored(this.#store, reply, plan),
						),
			),
		);
		const scored = read.filter(score => typeof score !== 'undefined');
		const { graders } = gradesOf(scored);
		return { graders, isComplete: scored.length === plans.length };
	}
}

interface ReadMessages {
	readonly scores: readonly MessageScores[];
	readonly messages: Facts['messages'];
}
