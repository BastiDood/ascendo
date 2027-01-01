import { settleAll } from '@ascendo/adapter/settle';
import type { NonEmptyTuple } from 'type-fest';

import { gateOf, lastOf, type Gate, type Replies } from '#attempts/index.ts';
import {
	blocks,
	gradesOf,
	readScored,
	type MessageScores,
	type PlannedScore,
	type Scored,
	type SessionGrades,
} from '#grading/index.ts';
import type { Store, StoredReply } from '#store/index.ts';
import type { PlannedConversation, PlannedMessage } from '#suite/index.ts';

import { InvalidVoteError, type ReplyGrader, type ScoreWriter } from './grade/index.ts';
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
	/** Absent when only another Case needs this reply. */
	readonly attempt?: number | undefined;
}

/** What this Invocation knows of the scores of one reply. */
class KnownScores {
	readonly scored = new Map<PlannedScore, Scored | InvalidVoteError>();
	checking?: Promise<Gate>;
	checks?: SessionGrades;
	all?: Promise<void>;
	#remaining: number;
	#ready: PromiseWithResolvers<void> | null = null;

	constructor({ blocking }: MessageScores) {
		this.#remaining = blocking.length;
	}

	/** A follow-up can start before the other Graders finish or the Evidence closes. */
	async waitForBlocking(batch: Promise<void>) {
		if (this.#remaining === 0) return;
		this.#ready = Promise.withResolvers();
		// A failed batch may never supply every score.
		await Promise.race([this.#ready.promise, batch]);
	}

	readonly record = (plan: PlannedScore, score: Scored | InvalidVoteError) => {
		this.scored.set(plan, score);
		if (this.#remaining > 0 && blocks(plan) && --this.#remaining === 0) {
			this.#ready?.resolve();
			this.#ready = null;
		}
	};
}

interface RequestedReply extends GradedReply {
	readonly attempt: number;
}

/** The grades of the replies of one conversation. Each Grader runs at most once on a reply. */
export class ConversationGrades {
	/** Where each checked reply leaves its Attempt by the ID of its Session. */
	readonly gates: ReadonlyMap<string, Gate>;
	readonly #gates = new Map<string, Gate>();
	readonly #known = new Map<string, KnownScores>();
	/** A prerequisite has no Run to wait for its Evidence to close. */
	readonly #closing = new Map<string, Promise<void>>();
	readonly #planned: PlannedConversation;
	readonly #sharedTranscripts: ReadonlySet<number>;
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
		this.#sharedTranscripts = sharedTranscriptsOf(planned.messages);
		this.#messages = messages;
		this.#parts = parts;
	}

	/** Runs the Blocking Graders on the last of `replies`. */
	async check(chains: ScoreWriter, reply: GradedReply) {
		const { id } = lastOf(reply.replies);
		const previous = this.#gates.get(id);
		if (typeof previous !== 'undefined') return previous;

		const message = this.#scoresOf(reply.message);
		if (message.blocking.length === 0) {
			this.#gates.set(id, 'open');
			return 'open';
		}

		const known = this.#known.getOrInsertComputed(id, () => new KnownScores(message));
		// A child can ask first. The Run owns the whole batch through cleanup either way.
		if (typeof reply.attempt !== 'undefined') {
			known.all ??= this.#complete(chains, reply, message.scores, known);
		}
		known.checking ??= this.#blocking(chains, reply, message, known);
		const gate = await known.checking;
		this.#gates.set(id, gate);
		return gate;
	}

	/** The Chain lock outlives every reader and writer of this step. */
	async drain() {
		if (this.#closing.size === 0) return;
		try {
			await settleAll(this.#closing.values());
		} finally {
			this.#closing.clear();
		}
	}

	/** Every earlier reply in a Run has already passed through `check`. */
	checked(id: string) {
		const gate = this.#gates.get(id);
		if (typeof gate !== 'string') {
			throw new TypeError('Missing Blocking Grader result.');
		}

		const known = this.#known.get(id);
		return known?.checks ?? EMPTY;
	}

	/** A Run waits for every grade and for cleanup of the shared Evidence. */
	async grade(chains: ScoreWriter, request: RequestedReply) {
		const message = this.#scoresOf(request.message);
		if (message.scores.length === 0) return EMPTY;

		const { id } = lastOf(request.replies);
		const known = this.#known.getOrInsertComputed(id, () => new KnownScores(message));
		known.all ??= this.#complete(chains, request, message.scores, known);
		await known.all;
		return message.blocking.length === message.scores.length &&
			typeof known.checks !== 'undefined'
			? known.checks
			: resultsOf(message.scores, known);
	}

	async #blocking(
		chains: ScoreWriter,
		request: GradedReply,
		{ blocking }: MessageScores,
		known: KnownScores,
	) {
		const { id } = lastOf(request.replies);
		let batch = known.all;
		if (typeof batch === 'undefined') {
			batch = this.#complete(chains, request, blocking, known);
			this.#closing.set(id, batch);
		}
		await known.waitForBlocking(batch);

		const result = resultsOf(blocking, known);
		if (result instanceof InvalidVoteError) return result;
		known.checks = result;
		return gateOf(request.message.case.id, id, request.replies.length - 1, result.graders);
	}

	#scoresOf({ path }: Pick<PlannedMessage, 'path'>) {
		const index = lastOf(path);
		const scores = this.#messages[index];
		if (typeof scores === 'undefined') throw new TypeError(`No message \`${index}\`.`);
		return scores;
	}

	/** Reads the scores that are not known yet and computes those that the Store lacks. */
	async #complete(
		chains: ScoreWriter,
		{ message, replies, downstream, attempt }: GradedReply,
		plans: readonly PlannedScore[],
		known: KnownScores,
	) {
		const { store, grader, starts } = this.#parts;
		const reply = lastOf(replies);
		const conversation = this.#planned;
		const shared = this.#sharedTranscripts;
		const closing = this.#closing.get(reply.id);
		// A Store lookup can have opened this same Evidence directory.
		if (typeof closing !== 'undefined') await closing;
		if (reply.scores.size === 0 && known.scored.size === 0) {
			await grade(plans);
			return;
		}

		let missing: PlannedScore[] | undefined;
		let reading: Promise<void>[] | undefined;
		let unreadable: PlannedScore[] | undefined;

		for (const plan of plans) {
			if (known.scored.has(plan)) continue;
			if (plan.digest === null || !reply.scores.has(plan.digest)) {
				missing ??= [];
				missing.push(plan);
			} else {
				reading ??= [];
				reading.push(read(plan));
			}
		}

		// Known misses need no Store read. A corrupt score can reuse the directory after cleanup.
		if (typeof reading === 'undefined') {
			if (typeof missing !== 'undefined') await grade(missing);
			return;
		}
		if (typeof missing !== 'undefined') reading.push(grade(missing));
		await settleAll(reading);
		if (typeof unreadable !== 'undefined') await grade(unreadable);

		async function read(plan: PlannedScore) {
			const stored = await readScored(store, reply, plan);
			if (typeof stored !== 'undefined') return known.record(plan, stored);
			unreadable ??= [];
			unreadable.push(plan);
		}

		async function grade(batch: readonly PlannedScore[]) {
			// A later request for this Run can need the rest of its Judges.
			const split =
				typeof attempt === 'undefined' &&
				message.isSelected &&
				!message.case.judges.every(({ frontMatter }) => frontMatter.blockOnFailure);
			const sharedTurns = split
				? message.path.length
				: message.path.findLastIndex(index => shared.has(index)) + 1;
			await starts.workspace(conversation.start);
			await grader.grade(chains, {
				conversation,
				subject: message.case.id,
				replies,
				missing: batch,
				onScore: known.record,
				downstream,
				attempt,
				sharedTurns,
			});
		}
	}
}

const EMPTY = gradesOf([]);

function resultsOf(plans: readonly PlannedScore[], { scored }: KnownScores) {
	const values: Scored[] = [];
	for (const plan of plans) {
		const value = scored.get(plan);
		if (typeof value === 'undefined') throw new TypeError('A planned score has no value.');
		if (value instanceof InvalidVoteError) return value;
		values.push(value);
	}
	return gradesOf(values);
}

/** Only overlapping Judge requests need a reusable copy of their common prefix. */
export function sharedTranscriptsOf(
	messages: readonly Pick<PlannedMessage, 'case' | 'path' | 'isSelected'>[],
) {
	const seen = new Set<number>();
	const shared = new Set<number>();
	for (const {
		case: { judges },
		path,
		isSelected,
	} of messages) {
		const blocking = judges.some(({ frontMatter }) => frontMatter.blockOnFailure);
		const own = isSelected && !judges.every(({ frontMatter }) => frontMatter.blockOnFailure);
		if (!blocking && !own) continue;

		for (const index of path) {
			if (seen.has(index)) shared.add(index);
			seen.add(index);
		}
	}
	return shared;
}
