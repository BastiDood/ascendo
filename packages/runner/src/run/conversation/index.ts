import { settleAll } from '@ascendo/adapter/settle';
import type { NonEmptyTuple, Writable } from 'type-fest';

import { lastOf, StoredAttempts } from '#run/attempts/index.ts';
import { keyMessages, Start, type KeyedMessage } from '#run/chain.ts';
import type { Invocation } from '#run/invocation.ts';
import { lockChain } from '#run/lock/index.ts';
import type { PlannedConversation } from '#run/plan/index.ts';
import type { FinishedRun } from '#run/report/index.ts';
import type { Reuse } from '#run/reuse.ts';
import { prepareMessages } from '#run/scores.ts';
import { startOf } from '#run/starts.ts';

import { OpenConversation, type ChosenAttempt } from './open/index.ts';
import { WaveProgress, type ProgressEvents, type WaveBudget } from './progress.ts';
import { finishRun, interruptedRun } from './record.ts';

export type { ProgressEvents, WaveBudget };

/** What a wave asks of every conversation of a role. */
export interface ConversationWave extends WaveBudget, ProgressEvents {
	/** Stops the Invocation. An error that follows a stop is only its consequence. */
	readonly fail: (error: unknown) => void;
}

/** What the first Wave read and why it reuses that or runs new Sessions. */
interface Opened {
	readonly conversation: OpenConversation;
	readonly stored: StoredAttempts;
	readonly reuse: Reuse;
}

/**
 * The conversation that every Run of a Case sends in one Condition. Each Attempt starts at the first
 * message. A stored Attempt resumes after the last message that an edit leaves valid.
 */
export class Conversation {
	readonly planned: PlannedConversation;
	readonly #invocation: Invocation;
	readonly #start: Start;
	readonly #keyed: NonEmptyTuple<KeyedMessage>;
	#opened?: Opened;

	constructor(invocation: Invocation, planned: PlannedConversation) {
		const [first] = planned.messages;
		const root = { world: first.world, ...startOf(invocation.starts, first) };
		this.planned = planned;
		this.#invocation = invocation;
		this.#start = new Start(root, []);
		this.#keyed = keyMessages(invocation, planned);
	}

	/** Absent until the first Wave has read the Store. */
	get opened() {
		return this.#opened;
	}

	/** Brings the conversation to the runs of the wave and returns the record of each. */
	async run({ fail, runs, before, ...events }: ConversationWave) {
		const { signal } = this.#invocation;
		using progress = new WaveProgress({ runs, before }, events, attempt =>
			interruptedRun(this.planned, attempt),
		);
		try {
			// Another invocation then waits for the sessions and their grades and reuses them.
			using _ = await this.#lock();
			const { conversation, stored, reuse: known } = await this.#read();
			let reuse = known;
			while (!signal.aborted) {
				// The reads of a new Session can rule out stored Attempts. The last selection then no longer holds.
				// oxlint-disable-next-line no-await-in-loop -- each pass depends on the Sessions of the last one
				const { chosen, reuse: reason } = await conversation.select(runs, reuse);
				reuse = reason;
				this.#opened = { conversation, stored, reuse };

				const missing = conversation.runs.missing(runs);
				if (missing === 0) {
					// oxlint-disable-next-line no-await-in-loop -- the loop ends here
					await conversation.recordBlocked(runs);
					break;
				}

				// A replaced Attempt had finished already. Another one takes its place.
				progress.require(missing);
				// oxlint-disable-next-line no-await-in-loop -- each pass depends on the selection before it
				await this.#fill(conversation, { runs, fail, progress, chosen });
			}
		} catch (error) {
			fail(error);
		}
		return await this.#recorded(runs);
	}

	/** Each chain key covers the one before it. The lock of the first chain thus guards all of them. */
	async #lock() {
		const { store, signal } = this.#invocation;
		const [{ key }] = this.#keyed;
		return await lockChain(store.lockOf(key), signal);
	}

	/** Gives each Run of the Wave its Attempt. A new Session can still rule out a counted one. */
	async #fill(conversation: OpenConversation, { runs: count, chosen, fail, progress }: Slots) {
		const { runs } = conversation;
		await settleAll(
			Array.from({ length: count }, async (_, index) => {
				const attempt = index + 1;
				try {
					const sessions = await sessionsOf(chosen[index]);
					await runs.record(sessions, async () => {
						const outcome = await conversation.grade(sessions, attempt);
						const run = finishRun(this.#invocation, this.planned, outcome, attempt);
						progress.finish(run);
						return run;
					});
				} catch (error) {
					fail(error);
					progress.finish(interruptedRun(this.planned, attempt));
				}
			}),
		);

		async function sessionsOf(stored: ChosenAttempt | undefined) {
			if (typeof stored === 'undefined') return await conversation.begin();
			return typeof stored.resume === 'undefined'
				? stored.attempt
				: await conversation.extend(stored);
		}
	}

	/** The Runs of the Wave in the order of their Attempts. A stop ends only the ones without a record. */
	async #recorded(count: number) {
		const settled = await Promise.allSettled(
			this.#opened?.conversation.runs.recorded(count) ?? [],
		);
		const finished = settled.filter(result => result.status === 'fulfilled');
		return Array.from({ length: count }, (_, index) => {
			const record = finished[index];
			return typeof record === 'undefined'
				? interruptedRun(this.planned, index + 1)
				: ({ ...record.value, attempt: index + 1 } satisfies FinishedRun);
		});
	}

	/** Reads the Store. The first read of a refreshed Condition deletes it. The caller holds the lock. */
	async #read(): Promise<ReadConversation> {
		const { store, refreshConditions, digests } = this.#invocation;
		const { key: last } = lastOf(this.#keyed);
		if (typeof this.#opened !== 'undefined') {
			const [blocked, ...chains] = await Promise.all([
				store.loadBlocked(last),
				...this.#keyed.map(async ({ key }) => await store.load(key)),
			]);
			this.#opened.stored.reread({ chains, blocked });
			return this.#opened;
		}

		const { condition } = this.planned;
		const isForced = refreshConditions.includes(condition);
		const chains = await settleAll(
			this.#keyed.map(async ({ key }) => {
				const chain = await store.load(key);
				return isForced ? await store.prune(key, chain, () => false) : chain;
			}),
		);
		const messages = await prepareMessages(this.#invocation, this.#keyed);
		const blocked = await store.loadBlocked(last);
		const stored = new StoredAttempts({ messages, digests, chains, blocked });
		const conversation = new OpenConversation(this.#invocation, this.planned, {
			start: this.#start,
			messages,
			stored,
		});
		const read: Writable<ReadConversation> = { conversation, stored };
		if (isForced) read.reuse = { type: 'forced' };
		return read;
	}
}

/** A refresh and an earlier Wave already know the reason. */
interface ReadConversation
	extends Pick<Opened, 'conversation' | 'stored'>, Partial<Pick<Opened, 'reuse'>> {}

interface Slots extends Pick<ConversationWave, 'runs' | 'fail'> {
	readonly progress: WaveProgress;
	/** The stored Attempts that take the first slots. */
	readonly chosen: readonly ChosenAttempt[];
}
