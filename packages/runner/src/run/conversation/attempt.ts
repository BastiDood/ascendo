import { settleAll } from '@ascendo/adapter/settle';
import type { Scheduling } from '@ascendo/core/harness';
import type { RunRecord, VoteError } from '@ascendo/reporter';
import type { Writable } from 'type-fest';

import {
	caseFacts,
	endOf,
	lastOf,
	repliesTo,
	type Attempt,
	type FinalStanding,
	type Gate,
	type Replies,
} from '#attempts/index.ts';
import { blockedGrades, type SessionGrades } from '#grading/index.ts';
import type { OpenChains, ResumeData, Store, StoredReply } from '#store/index.ts';
import type { PlannedConversation } from '#suite/index.ts';

import type { Answers } from './answers.ts';
import type { ScoreWriter } from './grade/index.ts';
import type { ConversationGrades } from './grades.ts';
import { messageAt, subjectAt, type Facts, type KnownReplies } from './known.ts';
import type { Priorities } from './priority.ts';
import {
	finishRun,
	interruptedRun,
	type Answer,
	type RecordContext,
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
	readonly priorities: Priorities;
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
	const { standing, replies } = endOf(view, repliesTo(attempt, view.path));
	switch (standing) {
		case 'unknown':
		case 'open':
			break;
		case 'completed':
		case 'blocked':
		case 'unscored':
		case 'errored':
			return recordKey(index, lastOf(replies));
	}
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
	/** The indexes of the messages of the Cases that need a Run. */
	readonly #wanted: ReadonlySet<number>;
	readonly #shared: SharedParts;
	readonly #reached = new Map<number, Promise<Reached>>();
	/** The Attempt then finishes even when another one errors. */
	#hasStarted = false;

	constructor(chains: AttemptChains, { stored, cases }: PendingAttempt, shared: SharedParts) {
		this.#chains = chains;
		this.#stored = stored;
		this.#wanted = new Set(cases.keys());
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
		const { records, planned, grades, priorities } = this.#shared;
		const message = messageAt(planned, index);
		const { path } = message;

		if (typeof standing === 'object') return unscored(standing.voteError);

		let graders: SessionGrades['graders'] = [];
		let votes: Answer['votes'] = NO_VOTES;
		if (standing === 'blocked') {
			const { case: blocker } = messageAt(planned, path[replies.length - 1] ?? index);
			graders = blockedGrades(message.case, blocker.id);
		} else if (replies.length === path.length) {
			// The other Cases wait for the Blocking Graders. The other Graders of this Case can wait.
			const downstream = priorities.after(index, this.#wanted);
			if (downstream > 0 && standing === 'completed') {
				await this.#check(index, replies, downstream);
			}

			const result = await grades.grade(this.#chains, {
				message,
				replies,
				downstream: 0,
				label: { kind: 'run', attempt: number },
			});
			if ('voteError' in result) return unscored(result.voteError);

			const { graders: own, ...cast } = result;
			graders = own;
			votes = cast;
		}

		const [first, ...others] = replies;
		const answers: Replies<Answer> = await Promise.all([
			this.#describe(index, [first], votes),
			...others.map(
				async (_, place) =>
					await this.#describe(index, [first, ...others.slice(0, place + 1)], votes),
			),
		]);
		const subject = subjectAt(planned, index);
		return finishRun(records, subject, { standing, answers, graders });

		function unscored(voteError: VoteError) {
			return {
				case: message.case.id,
				condition: planned.condition,
				status: 'interrupted',
				voteError,
			} as const;
		}
	}

	async #answer(index: number): Promise<Reached> {
		const { planned, priorities } = this.#shared;
		const { path } = messageAt(planned, index);
		const before = path.at(-2);
		if (typeof before === 'undefined') {
			const first = await this.#replyTo(index);
			return { standing: standingOf(first), replies: [first] };
		}

		const { standing, replies } = await this.reach(before);
		if (standing !== 'completed') return { standing, replies };

		const gate = await this.#check(before, replies, priorities.after(before, this.#wanted));
		if (gate !== 'open') return { standing: gate, replies };

		const next = await this.#replyTo(index, lastOf(replies));
		const [first, ...others] = replies;
		return { standing: standingOf(next), replies: [first, ...others, next] };
	}

	/** The stored reply or that of a new Session. */
	async #replyTo(index: number, previous?: StoredReply) {
		const known = this.#stored?.get(index);
		return typeof known === 'undefined' ? await this.#send(index, previous) : known;
	}

	async #send(index: number, previous: StoredReply | undefined) {
		const { store, sender, opening, planned, known, resumes, priorities, warmup } =
			this.#shared;
		const next: Writable<NextMessage> = {
			index,
			priority: priorities.send(index, this.#wanted),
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
		const { id } = lastOf(replies);
		return await grades.check(this.#chains, {
			message: messageAt(planned, index),
			replies,
			downstream,
			label: { kind: 'message', session: id },
		});
	}

	/** The last of `replies` for a Run of the Case at `index`. `votes` are those on the reply to its own message. */
	async #describe(index: number, replies: Replies<StoredReply>, votes: Answer['votes']) {
		const { planned, known, grades } = this.#shared;
		const { path } = messageAt(planned, index);
		const message = messageAt(planned, path[replies.length - 1] ?? index);
		const reply = lastOf(replies);
		const { id, completed } = reply;
		const own = known.own.has(id);
		// An errored Session has no reply to check.
		if (replies.length === path.length || !completed) {
			return { message, reply, own, checks: [], votes } satisfies Answer;
		}

		const result = await grades.checked(this.#chains, {
			message,
			replies,
			downstream: 0,
			label: { kind: 'message', session: id },
		});
		if ('voteError' in result) {
			throw new TypeError('A message followed an unscored Blocking Grader.');
		}

		const { graders: checks, ...cast } = result;
		return { message, reply, own, checks, votes: cast } satisfies Answer;
	}
}

function standingOf({ completed }: Pick<StoredReply, 'completed'>) {
	return completed ? 'completed' : 'errored';
}

const NO_VOTES: Answer['votes'] = { judgeSessions: [], judgeVersions: [] };
