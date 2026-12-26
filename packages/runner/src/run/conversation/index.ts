import { settleAll } from '@ascendo/adapter/settle';
import type { Scheduling } from '@ascendo/core/harness';
import type { FinishedRun } from '@ascendo/reporter';
import type { Writable } from 'type-fest';

import {
	decide,
	endOf,
	lastOf,
	missingRecord,
	type Attempt,
	type ConversationFacts,
	type Gate,
	type Question,
	type Slot,
} from '#attempts/index.ts';
import { planScores, type GraderDigests } from '#grading/index.ts';
import type { Reuse, StoredChain } from '#reuse/index.ts';
import type { OpenChains, ResumeData, Store, StoredChains, StoredReply } from '#store/index.ts';
import type { PlannedConversation, PlannedMessage } from '#suite/index.ts';

import { blockedGrades, type ScoreWriter, type SessionGrades } from './grade/index.ts';
import { ConversationGrades, type GradingParts } from './grades.ts';
import { priorityOf } from './priority.ts';
import { WaveProgress, type ProgressEvents, type WaveBudget } from './progress.ts';
import { finishRun, interruptedRun, type Answer, type RecordContext } from './record.ts';
import type { MessageSender, NextMessage } from './send/index.ts';
import { Warmup } from './send/warmup.ts';

export type { ProgressEvents, WaveBudget };

/** What a wave asks of every conversation of a role. */
export interface ConversationWave extends WaveBudget, ProgressEvents {
	/** Stops the Invocation. An error that follows a stop is only its consequence. */
	readonly fail: (error: unknown) => void;
}

/** What a conversation does with its Chains under their lock. */
export interface ConversationChains
	extends
		Disposable,
		ScoreWriter,
		Pick<OpenChains, 'read' | 'clear' | 'add' | 'lose' | 'block'> {}

interface ConversationStore extends Pick<Store, 'readScore' | 'readResume'> {
	readonly open: (...args: Parameters<Store['open']>) => Promise<ConversationChains>;
}

/** What the conversations of one harness share. */
export interface ConversationParts extends GradingParts {
	readonly store: ConversationStore;
	readonly graders: GraderDigests;
	readonly sender: Pick<MessageSender, 'send' | 'resumeOf'>;
	readonly records: RecordContext;
	readonly scheduling: Scheduling;
	/** The most Runs that the Waves of a Role can ask for. */
	readonly maxRuns: number;
	readonly signal: AbortSignal;
}

/** What the last decision found in the Store. */
interface Opened {
	/** Why the Case reuses its stored Attempts or runs new Sessions. The first decision tells it. */
	readonly reuse: Reuse;
	/** The Attempts that already belong to the conversation. */
	readonly held: number;
}

type Replies = Attempt<StoredReply>;
type StoredSlot = Slot<StoredReply>;

/**
 * The conversation that every Run of a Case sends in one Condition. Each Attempt starts at the first
 * message. A stored Attempt resumes after the last message that an edit leaves valid. `decide` picks
 * the Attempts that count. This class performs what the decision asks for.
 */
export class Conversation {
	readonly planned: PlannedConversation;
	readonly #parts: ConversationParts;
	readonly #warmup: Warmup;
	/** Absent until the first Wave has planned the scores. */
	#grades?: ConversationGrades;
	#stored: StoredChains = { chains: [], blocked: [] };
	readonly #gates = new Map<string, Gate>();
	readonly #resumes = new Map<string, Promise<ResumeData | undefined>>();
	readonly #resumable = new Map<string, boolean>();
	/** The Sessions that this Invocation ran. An errored one that is missing here would run again forever. */
	readonly #own = new Set<string>();
	/** The record of each finished Attempt by its last Session. */
	readonly #records = new Map<string, Promise<FinishedRun>>();
	#isRefreshed: boolean;
	#opened?: Opened;

	/** `isRefreshed` replaces the stored Attempts. */
	constructor(planned: PlannedConversation, parts: ConversationParts, isRefreshed: boolean) {
		this.planned = planned;
		this.#parts = parts;
		this.#warmup = new Warmup(parts.scheduling.runs);
		this.#isRefreshed = isRefreshed;
	}

	/** Absent until the first Wave has read the Store. */
	get opened() {
		return this.#opened;
	}

	/** Brings the conversation to the runs of the wave and returns the record of each. */
	async run({ fail, runs, before, ...events }: ConversationWave) {
		const { store, graders, signal } = this.#parts;
		const {
			planned,
			planned: { messages },
		} = this;
		using progress = new WaveProgress({ runs, before }, events, attempt =>
			interruptedRun(planned, attempt),
		);
		try {
			this.#grades ??= new ConversationGrades(
				planned,
				await planScores(graders, messages),
				this.#parts,
			);
			const [{ key }, ...others] = messages;
			// Another invocation then waits for the sessions and their grades and reuses them.
			using chains = await store.open([key, ...others.map(({ key }) => key)], signal);
			const isRefreshed = this.#isRefreshed;
			this.#isRefreshed = false;
			this.#stored = isRefreshed ? await chains.clear() : await chains.read();

			while (!signal.aborted) {
				// The reads of a new Session can rule out stored Attempts. The last decision then no longer holds.
				// oxlint-disable-next-line no-await-in-loop -- each pass depends on the Sessions of the last one
				const { slots, held, reuse } = await this.#decide(chains, runs);
				const reason: Reuse = isRefreshed ? { type: 'forced' } : reuse;
				this.#opened = { held, reuse: this.#opened?.reuse ?? reason };

				const due = slots
					.entries()
					.filter(([, slot]) => !this.#isRecorded(slot))
					.toArray();
				if (due.length === 0) {
					// oxlint-disable-next-line no-await-in-loop -- the loop ends here
					await this.#recordBlocked(chains, slots);
					break;
				}

				// A replaced Attempt had finished already. Another one takes its place.
				progress.require(due.length);
				// oxlint-disable-next-line no-await-in-loop -- each pass depends on the decision before it
				await settleAll(
					due.map(async ([index, slot]) => {
						try {
							progress.finish(await this.#settle(chains, slot, index + 1));
						} catch (error) {
							fail(error);
							progress.finish(interruptedRun(planned, index + 1));
						}
					}),
				);
			}
		} catch (error) {
			fail(error);
		}
		return await this.#recorded(runs);
	}

	#isRecorded(slot: StoredSlot) {
		if (slot.kind === 'new') return false;

		const { id } = lastOf(slot.attempt);
		return this.#records.has(id);
	}

	/** Answers what the decision asks. Each Attempt passes its Blocking Graders on its own. */
	async #decide(chains: ConversationChains, wanted: number) {
		while (true) {
			const decision = decide(this.#facts, wanted);
			switch (decision.kind) {
				case 'ask':
					// oxlint-disable-next-line no-await-in-loop -- an answer can raise another question
					await this.#answer(chains, decision);
					break;
				case 'decided': {
					const { slots, held } = decision;
					const { starts, maxRuns } = this.#parts;
					// Copy the Workspace now if a Session can still need it. A later edit then changes nothing.
					if (held < maxRuns || slots.some(({ kind }) => kind !== 'finish')) {
						// oxlint-disable-next-line no-await-in-loop -- the loop ends here
						await starts.workspace(this.planned.start);
					}
					return decision;
				}
			}
		}
	}

	async #answer(chains: ConversationChains, { resume, follow }: Question<StoredReply>) {
		await settleAll([
			...resume.map(async reply => {
				const data = await this.#resumeOf(reply);
				this.#resumable.set(reply.id, typeof data !== 'undefined');
			}),
			...follow.map(async attempt => {
				await this.#follow(chains, attempt);
			}),
		]);
	}

	/** Sends the messages that the Run still lacks and grades its last reply. */
	async #settle(chains: ConversationChains, slot: StoredSlot, number: number) {
		const attempt = await this.#finish(chains, slot);
		const { id } = lastOf(attempt);
		// A changed Attempt has another last Session and gets a new record.
		return await this.#records.getOrInsertComputed(
			id,
			async () => await this.#record(chains, attempt, number),
		);
	}

	async #finish(chains: ConversationChains, slot: StoredSlot) {
		switch (slot.kind) {
			case 'finish':
				return slot.attempt;
			case 'continue':
				return await this.#continue(chains, slot.attempt);
			case 'new': {
				const first = await this.#send(chains, 0);
				return await this.#continue(chains, [first]);
			}
		}
	}

	/** Sends messages until a reply ends the Attempt. */
	async #continue(chains: ConversationChains, attempt: Replies): Promise<Replies> {
		const { standing } = await this.#follow(chains, attempt);
		if (standing !== 'open') return attempt;

		const next = await this.#send(chains, attempt.length, lastOf(attempt));
		return await this.#continue(chains, [...attempt, next]);
	}

	async #send(chains: ConversationChains, index: number, previous?: StoredReply) {
		const { sender, scheduling } = this.#parts;
		const next: Writable<NextMessage> = {
			index,
			priority: priorityOf(this.planned, index, scheduling.votes),
		};
		if (typeof previous !== 'undefined') {
			const resume = await this.#resumeOf(previous);
			if (typeof resume === 'undefined') {
				throw new TypeError(`No Resume Data of \`${previous.id}\`.`);
			}
			next.previous = { reply: previous, resume };
		}

		const reply = await this.#warmup.run(
			async waiting =>
				await sender.send(chains, this.planned, {
					...next,
					priority: next.priority + waiting,
				}),
		);
		this.#add(index, reply);
		return reply;
	}

	/** The next decision counts the Session. */
	#add(index: number, reply: StoredReply) {
		const chains = Array.from(this.#stored.chains);
		const chain = chains[index];
		if (typeof chain === 'undefined') throw new TypeError(`No chain \`${index}\`.`);
		chains[index] = { ...chain, sessions: [...chain.sessions, reply] };
		this.#stored = { ...this.#stored, chains };
		this.#own.add(reply.id);
	}

	/** Only a reply to the message of the Case itself has every Grader to run. */
	async #record(chains: ConversationChains, attempt: Replies, number: number) {
		const { records } = this.#parts;
		const { messages, case: subject } = this.planned;
		const { standing, replies } = await this.#follow(chains, attempt);
		switch (standing) {
			case 'open':
				throw new TypeError(`An Attempt of case \`${subject.id}\` awaits a message.`);
			case 'blocked': {
				const answers = await this.#answersOf(replies);
				const { message } = lastOf(answers);
				const graders = blockedGrades(subject, message.case.id);
				return finishRun(records, this.planned, { standing, answers, graders }, number);
			}
			case 'errored':
			case 'completed': {
				// An errored earlier message leaves the Case without a reply to grade.
				const { graders, ...votes } =
					replies.length < messages.length
						? NO_GRADES
						: await this.#graded.grade(chains, replies, {
								kind: 'run',
								attempt: number,
							});
				const answers = await this.#answersOf(replies, votes);
				return finishRun(records, this.planned, { standing, answers, graders }, number);
			}
		}
	}

	/** `votes` are those on the reply to the last message of the conversation. */
	async #answersOf([first, ...others]: Replies, votes: Answer['votes'] = NO_GRADES) {
		const { messages } = this.planned;
		const [root] = messages;
		return await Promise.all([
			this.#answerOf(root, first, votes),
			...others.map(async (reply, index) => {
				const message = messages[index + 1];
				if (typeof message !== 'undefined') {
					return await this.#answerOf(message, reply, votes);
				}
				throw new TypeError(`No message for \`${reply.id}\`.`);
			}),
		]);
	}

	async #answerOf(message: PlannedMessage, reply: StoredReply, votes: Answer['votes']) {
		const own = this.#own.has(reply.id);

		if (message === lastOf(this.planned.messages)) {
			return { message, reply, own, checks: [], votes } satisfies Answer;
		}

		const checked = await this.#graded.checkOf(reply);
		const { graders: checks, ...cast } = checked ?? NO_GRADES;
		return { message, reply, own, checks, votes: cast } satisfies Answer;
	}

	/** Runs the Blocking Graders from the first reply on until one ends the Attempt. Returns the replies up to it. */
	async #follow(chains: ConversationChains, attempt: Replies) {
		const [first, ...others] = attempt;
		while (true) {
			const { standing, index } = endOf(this.#facts, attempt);
			const replies: Replies = [first, ...others.slice(0, index)];
			if (standing !== 'unknown') return { standing, replies };

			// oxlint-disable-next-line no-await-in-loop -- a blocked reply ends the Attempt
			const { gate } = await this.#graded.check(chains, replies);
			const { id } = lastOf(replies);
			this.#gates.set(id, gate);
		}
	}

	async #resumeOf(reply: StoredReply) {
		const { store, sender } = this.#parts;
		return await this.#resumes.getOrInsertComputed(
			reply.id,
			async () => await sender.resumeOf(store, reply),
		);
	}

	/** Another machine cannot continue the Blocked Attempts. The others show by their last reply where they belong. */
	async #recordBlocked(chains: ConversationChains, slots: readonly StoredSlot[]) {
		const facts = this.#facts;
		await settleAll(
			slots.map(async slot => {
				if (slot.kind === 'new') return;

				const { standing, index } = endOf(facts, slot.attempt);
				if (standing !== 'blocked') return;

				const record = missingRecord(facts, slot.attempt, index);
				if (typeof record !== 'undefined') await chains.block(record);
			}),
		);
	}

	/** The Runs of the Wave in the order of their Attempts. A stop ends only the ones without a record. */
	async #recorded(count: number) {
		const settled = await Promise.allSettled(this.#recordsOf(count));
		const finished = settled.filter(result => result.status === 'fulfilled');
		return Array.from({ length: count }, (_, index) => {
			const record = finished[index];
			return typeof record === 'undefined'
				? interruptedRun(this.planned, index + 1)
				: ({ ...record.value, attempt: index + 1 } satisfies FinishedRun);
		});
	}

	/** A stop leaves questions open. An Attempt without an answer then has no record either. */
	#recordsOf(count: number) {
		if (typeof this.#grades === 'undefined') return [];

		const gates = new Map(this.#gates);
		const resumable = new Map(this.#resumable);
		for (const { id } of this.#stored.chains.flatMap(({ sessions }) => sessions)) {
			gates.getOrInsert(id, 'open');
			resumable.getOrInsert(id, false);
		}

		const decision = decide({ ...this.#facts, gates, resumable }, count);
		if (decision.kind === 'ask') throw new TypeError('Every question has an answer.');

		return decision.slots.reduce<Promise<FinishedRun>[]>((records, slot) => {
			if (slot.kind === 'new') return records;

			const { id } = lastOf(slot.attempt);
			const record = this.#records.get(id);
			if (typeof record !== 'undefined') records.push(record);
			return records;
		}, []);
	}

	get #facts(): ConversationFacts<StoredReply> {
		const { chains, blocked } = this.#stored;
		const [first, ...others] = this.#graded.scores;
		const [root = NO_CHAIN, ...later] = chains;
		return {
			messages: [
				{ scores: first, chain: root },
				...others.map((scores, index) => ({ scores, chain: later[index] ?? NO_CHAIN })),
			],
			blocked,
			digests: this.planned.digests,
			gates: this.#gates,
			resumable: this.#resumable,
			own: this.#own,
		};
	}

	get #graded() {
		if (typeof this.#grades === 'undefined') throw new TypeError('No Wave planned the scores.');
		return this.#grades;
	}
}

/** A stop can come before the first read. */
const NO_CHAIN: StoredChain<StoredReply> = {
	sessions: [],
	reached: new Set<string>(),
	broken: [],
};

const NO_GRADES: SessionGrades = { graders: [], judgeSessions: [], judgeVersions: [] };
