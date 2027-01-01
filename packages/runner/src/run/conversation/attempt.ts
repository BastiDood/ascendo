import { settleAll } from '@ascendo/adapter/settle';
import type { Scheduling } from '@ascendo/core/harness';
import type { RunRecord, VoteError } from '@ascendo/reporter';
import type { Writable } from 'type-fest';

import {
	caseFacts,
	endOf,
	hasEnded,
	lastOf,
	repliesTo,
	type Attempt,
	type FinalStanding,
	type Gate,
	type Replies,
} from '#attempts/index.ts';
import { blockedGrades, type SessionGrades } from '#grading/index.ts';
import { scoreRun } from '#score/index.ts';
import type { OpenChains, ResumeData, Store, StoredReply } from '#store/index.ts';
import type { PlannedConversation } from '#suite/index.ts';

import type { Answers } from './answers.ts';
import type { ScoreWriter } from './grade/index.ts';
import type { ConversationGrades } from './grades.ts';
import { messageAt, subjectAt, type Facts, type KnownReplies } from './known.ts';
import { prioritiesOf } from './priority.ts';
import {
	finishRun,
	interruptedRun,
	type Answer,
	type RecordContext,
	type RunResult,
	type UnnumberedRun,
} from './record.ts';
import type { MessageSender, NextMessage } from './send/index.ts';
import { Warmup } from './send/warmup.ts';

export type StoredAttempt = Attempt<StoredReply>;

/** What an Attempt writes while the conversation holds its lock. */
export interface AttemptChains extends ScoreWriter, Pick<OpenChains, 'add' | 'lose'> {}

/** One Attempt with the Cases that still need a Run of it. */
export interface PendingAttempt {
	/** Absent for a new one. */
	readonly stored?: StoredAttempt;
	/** The number of the Run by the index of the message of its Case. */
	readonly cases: Map<number, number>;
}

interface AttemptEvents {
	/** Stops the Invocation. */
	readonly fail: (error: unknown) => void;
	readonly finish: (index: number, record: RunRecord) => void;
}

/** What the Attempts of the conversations of one harness share. */
export interface AttemptParts {
	readonly store: Pick<Store, 'readResume'>;
	readonly sender: Pick<MessageSender, 'send' | 'resumeOf'>;
	readonly records: RecordContext;
	readonly scheduling: Scheduling;
	/** Aborts once a Session of the harness errored. No other Attempt starts then. */
	readonly opening: AbortSignal;
}

/** What the Attempts of one conversation share. */
export interface AttemptState {
	readonly planned: PlannedConversation;
	readonly known: KnownReplies;
	readonly grades: ConversationGrades;
	/** The Resume Data of each reply that another message could follow. */
	readonly resumes: Answers<ResumeData | undefined, boolean>;
}

/** Runs the Attempts of one conversation. It keeps the record of each finished Run. */
export class AttemptRunner {
	readonly #shared: SharedParts;
	/** By the Case and the last Session of the Attempt. */
	readonly #records = new Map<string, Promise<UnnumberedRun>>();

	constructor(parts: AttemptParts, state: AttemptState) {
		this.#shared = { ...parts, ...state, warmup: new Warmup(parts.scheduling.runs) };
	}

	/** Whether the Attempt has a finished Run of the Case. */
	isRecorded(facts: Facts, index: number, attempt: StoredAttempt) {
		const key = keyOf(facts, index, attempt);
		return typeof key !== 'undefined' && this.#records.has(key);
	}

	/** Absent while the Attempt has no finished Run of the Case. A failure reached the caller of `run` already. */
	async recordOf(facts: Facts, index: number, attempt: StoredAttempt) {
		const key = keyOf(facts, index, attempt);
		const [settled] = await Promise.allSettled([
			typeof key === 'undefined' ? key : this.#records.get(key),
		]);
		if (settled.status === 'fulfilled') return settled.value;
	}

	/** Runs each Case of one Attempt. A changed Attempt has another last Session and gets a new record. */
	async run(chains: AttemptChains, pending: PendingAttempt, { fail, finish }: AttemptEvents) {
		const { planned, opening } = this.#shared;
		const attempt = new OpenAttempt(chains, pending, this.#shared);
		await settleAll(
			pending.cases.entries().map(async ([index, number]) => {
				try {
					const reached = await attempt.reach(index);
					const record = await this.#records.getOrInsertComputed(
						recordKey(index, lastOf(reached.replies)),
						async () => await attempt.record(index, reached, number),
					);
					finish(index, { ...record, attempt: number });
				} catch (error) {
					// An Attempt that never started is no failure.
					if (!opening.aborted || error !== opening.reason) fail(error);
					finish(index, interruptedRun(subjectAt(planned, index), number));
				}
			}),
		);
	}
}

/** Absent while the Attempt goes on. */
function keyOf(facts: Facts, index: number, attempt: StoredAttempt) {
	const view = caseFacts(facts, index);
	const end = endOf(view, repliesTo(attempt, view.path));
	if (hasEnded(end)) return recordKey(index, lastOf(end.replies));
}

/** Two Cases can share the reply that ended their Runs. */
function recordKey(index: number, { id }: Pick<StoredReply, 'id'>) {
	return `${index}:${id}`;
}

interface SharedParts extends AttemptParts, AttemptState {
	/** The first Session of the conversation can write the prompt prefix for all of them. */
	readonly warmup: Warmup;
}

/** Where an Attempt got on the way to the message of a Case. */
interface Reached {
	readonly standing: FinalStanding | Exclude<Gate, string>;
	/** The last one ended the Attempt or answers the message. */
	readonly replies: Replies<StoredReply>;
}

/** One Attempt while its messages go out. Each message goes out at most once. The Cases after it share the reply. */
class OpenAttempt {
	readonly #chains: AttemptChains;
	readonly #stored: StoredAttempt | undefined;
	readonly #priorityAt;
	readonly #cases: PendingAttempt['cases'];
	readonly #shared: SharedParts;
	readonly #reached = new Map<number, Promise<Reached>>();
	/** The Attempt then finishes even when another one errors. */
	#hasStarted = false;

	constructor(chains: AttemptChains, { stored, cases }: PendingAttempt, shared: SharedParts) {
		this.#chains = chains;
		this.#stored = stored;
		this.#cases = cases;
		this.#priorityAt = prioritiesOf(shared.planned.messages, shared.scheduling.votes, cases);
		this.#shared = shared;
	}

	/** Sends every message on the way to the one at `index` and then that one. An ended Attempt sends none. */
	async reach(index: number) {
		return await this.#reached.getOrInsertComputed(
			index,
			async () => await this.#answer(index),
		);
	}

	/** Only a reply to the message of the Case itself has every Grader to run. */
	async record(index: number, { standing, replies }: Reached, number: number) {
		const { records, planned, grades } = this.#shared;
		const message = messageAt(planned, index);
		const { path } = message;

		if (typeof standing === 'object') {
			return 'voteError' in standing
				? unscored(standing.voteError)
				: ({
						case: message.case.id,
						condition: planned.condition,
						status: 'interrupted',
						reason: 'prerequisite',
						prerequisite: standing.prerequisite,
					} as const);
		}

		let result: RunResult;
		let votes: Answer['votes'] = NO_VOTES;
		if (standing === 'blocked') {
			const { case: blocker } = messageAt(planned, path[replies.length - 1] ?? index);
			result = {
				status: standing,
				score: 0,
				graders: blockedGrades(message.case, blocker.id),
			};
		} else {
			let graders: SessionGrades['graders'] = [];
			if (replies.length === path.length) {
				const { after } = this.#priorityAt(index);
				const graded = await grades.grade(this.#chains, {
					message,
					replies,
					downstream: standing === 'completed' ? after : 0,
					attempt: number,
				});
				if ('voteError' in graded) return unscored(graded.voteError);
				({ graders } = graded);
				votes = graded;
			}

			const credit = scoreRun(graders);
			result =
				standing === 'errored'
					? { status: standing, score: credit.score, graders }
					: { status: standing, ...credit, graders };
		}

		const { known } = this.#shared;
		const answers: [Answer, ...Answer[]] = [describe(replies[0], 0)];
		for (let place = 1; place < replies.length; ++place) {
			const reply = replies[place];
			if (typeof reply === 'undefined') throw new TypeError('Missing reply.');
			answers.push(describe(reply, place));
		}

		const subject = subjectAt(planned, index);
		return finishRun(records, subject, answers, result);

		function describe(reply: StoredReply, place: number): Answer {
			const at = path[place];
			if (typeof at === 'undefined') throw new TypeError('Missing message.');

			const own = known.own.has(reply.id);
			const message = messageAt(planned, at);

			if (at === index || !reply.completed) return { message, reply, own, checks: [], votes };

			const checked = grades.checked(reply.id);
			return { message, reply, own, checks: checked.graders, votes: checked };
		}

		function unscored(voteError: VoteError) {
			return {
				case: message.case.id,
				condition: planned.condition,
				status: 'interrupted',
				reason: 'vote-error',
				voteError,
			} as const;
		}
	}

	async #answer(index: number): Promise<Reached> {
		const { planned } = this.#shared;
		const { path } = messageAt(planned, index);
		const before = path.at(-2);
		if (typeof before === 'undefined') {
			const first = await this.#replyTo(index);
			return { standing: standingOf(first), replies: [first] };
		}

		const { standing, replies } = await this.reach(before);
		if (standing !== 'completed') return { standing, replies };

		const { after } = this.#priorityAt(before);
		const gate = await this.#check(before, replies, after);
		if (gate !== 'open') return { standing: gate, replies };

		const next = await this.#replyTo(index, lastOf(replies));
		return { standing: standingOf(next), replies: [...replies, next] };
	}

	/** The stored reply or that of a new Session. */
	async #replyTo(index: number, previous?: StoredReply) {
		const known = this.#stored?.get(index);
		return typeof known === 'undefined' ? await this.#send(index, previous) : known;
	}

	async #send(index: number, previous: StoredReply | undefined) {
		const { store, sender, opening, planned, known, resumes, warmup } = this.#shared;
		const { send } = this.#priorityAt(index);
		const next: Writable<NextMessage> = {
			index,
			priority: send,
			starts: !this.#hasStarted,
		};
		if (typeof previous !== 'undefined') {
			const resume = await resumes.ask(
				previous.id,
				async () => await sender.resumeOf(store, previous),
			);
			if (typeof resume === 'undefined') {
				throw new TypeError(`No Resume Data of \`${previous.id}\`.`);
			}
			next.previous = { reply: previous, resume };
		}

		const reply = await warmup.run(async waiting => {
			if (next.starts) opening.throwIfAborted();
			return await sender.send(this.#chains, planned, {
				...next,
				priority: next.priority + waiting,
			});
		});
		this.#hasStarted = true;
		known.add(index, reply);
		return reply;
	}

	/** Runs the Blocking Graders on the last of `replies`, which answers the message at `index`. */
	async #check(index: number, replies: Replies<StoredReply>, downstream: number) {
		const { planned, grades } = this.#shared;
		const attempt = this.#cases.get(index);
		return await grades.check(this.#chains, {
			message: messageAt(planned, index),
			replies,
			downstream,
			attempt,
		});
	}
}

function standingOf({ completed }: Pick<StoredReply, 'completed'>) {
	return completed ? 'completed' : 'errored';
}

const NO_VOTES: Answer['votes'] = { judgeSessions: [], judgeVersions: [] };
