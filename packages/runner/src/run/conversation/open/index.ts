import { settleAll } from '@ascendo/adapter/settle';
import type { NonEmptyTuple } from 'type-fest';

import {
	lastOf,
	type ResumableAttempt,
	type StoredAttempt,
	type StoredAttempts,
} from '#attempts/index.ts';
import type { Message } from '#grading/index.ts';
import { loadedPlugins } from '#plugins/index.ts';
import { observationDigests, type Reuse } from '#reuse/index.ts';
import { AttemptGrader } from '#run/conversation/follow.ts';
import { MessageSender } from '#run/conversation/send/index.ts';
import type { Invocation } from '#run/invocation.ts';
import type { ResumeData } from '#store/resume.ts';
import type { NextMessage, Start } from '#suite/keys.ts';
import { longestJudge, messagePriority, type PlannedConversation } from '#suite/plan.ts';

import { ConversationRuns, type ChosenAttempt } from './runs.ts';

export type { Answer, GradedAttempt } from '#run/conversation/follow.ts';
export type { ChosenAttempt };

interface Opened {
	/** Where the first message begins. */
	readonly start: Start;
	readonly messages: NonEmptyTuple<Message>;
	readonly stored: StoredAttempts;
}

/** A conversation whose Sessions were read. Only it can count, extend, and grade an Attempt. */
export class OpenConversation {
	readonly runs: ConversationRuns;
	readonly #invocation: Invocation;
	readonly #messages: NonEmptyTuple<Message>;
	readonly #stored: StoredAttempts;
	readonly #sender: MessageSender;
	readonly #grader: AttemptGrader;
	/** The current digest of everything that a Session of the conversation can reach. */
	readonly #reachable: Readonly<Record<string, string>>;

	constructor(
		invocation: Invocation,
		planned: PlannedConversation,
		{ start, messages, stored }: Opened,
	) {
		// The Votes of the slowest Judge of the Case wait for each other.
		const judgeSteps = longestJudge(planned.case.judges, invocation.voteOrder);
		const { length } = messages;
		const conversation = {
			planned,
			start,
			messages,
			stored,
			priorityOf: (message: number) =>
				messagePriority({ messages: length, message, judgeSteps }),
		};
		this.runs = new ConversationRuns(stored);
		this.#invocation = invocation;
		this.#messages = messages;
		this.#stored = stored;
		this.#sender = new MessageSender(invocation, conversation);
		this.#grader = new AttemptGrader(invocation, conversation);
		this.#reachable = Object.fromEntries(
			observationDigests(
				loadedPlugins(invocation.plugins, planned.condition, planned.case.plugins),
				start.world.values().map(({ server }) => server),
			),
		);
	}

	/**
	 * Picks the stored Attempts that count and prepares the first `wanted` ones. Returns them with the
	 * reason why the Case reuses them or runs new Sessions. A `known` reason stands while any counts.
	 */
	async select(wanted: number, known?: Reuse) {
		const { current, resumable, stranded, unscored } = await this.#stored.select({
			resumeOf: async attempt => {
				const { id, evidence } = lastOf(attempt);
				// An Attempt that went on would also need it for a new Grader.
				if (typeof evidence !== 'undefined') return await this.#sender.resumeOf(id);
			},
			hasEnded: async attempt => await this.#hasEnded(attempt),
		});
		this.runs.apply({ current, resumable });

		const chosen = await settleAll(
			[...current, ...resumable]
				.slice(0, wanted)
				.map(async (stored): Promise<ChosenAttempt> => {
					const { attempt, resume } = stored;
					if (typeof resume === 'undefined') return stored;

					const hasEnded = await this.#hasEnded(attempt);
					if (hasEnded) return { attempt };

					this.#sender.reserve(resume);
					return stored;
				}),
		);

		let reuse = known;
		if (chosen.length === 0) {
			if (unscored.length > 0) reuse = { type: 'unscored' };
			else if (stranded.length > 0) reuse = { type: 'stranded' };
		}
		return { chosen, reuse: reuse ?? this.#stored.reuseOf(chosen) };
	}

	/** Sends every message of a new Attempt. */
	async begin() {
		const first = await this.#send(0);
		return await this.#continue([first]);
	}

	/** Sends the messages that the stored part of an Attempt still lacks. */
	async extend({ attempt, resume }: ResumableAttempt<StoredAttempt, ResumeData>) {
		const answers = await this.#grader.follow(attempt);
		const { entry, start } = lastOf(answers);
		const reply = await this.#send(attempt.length, {
			kind: 'next',
			start: start.after(entry),
			entry,
			resume,
		});
		return await this.#continue([...attempt, reply]);
	}

	/** This Invocation just ran the last Session. */
	async #continue(attempt: StoredAttempt): Promise<StoredAttempt> {
		const answers = await this.#grader.follow(attempt);
		const { standing, entry } = lastOf(answers);
		if (standing !== 'open') return attempt;

		const resume = await this.#sender.resumeOf(entry.id);
		if (typeof resume === 'undefined') {
			throw new TypeError(`No Resume Data of \`${entry.id}\`.`);
		}
		return await this.extend({ attempt, resume });
	}

	async #hasEnded(attempt: StoredAttempt) {
		const answers = await this.#grader.follow(attempt);
		const { standing } = lastOf(answers);
		return standing !== 'open';
	}

	async #send(index: number, next?: NextMessage) {
		const entry = await this.#sender.send(index, next);
		this.#stored.add(index, entry);
		return entry;
	}

	async grade(attempt: StoredAttempt, index: number) {
		return await this.#grader.grade(attempt, index);
	}

	/**
	 * Another machine cannot continue the Blocked Attempts of the first `count`. A record tells it that
	 * they belong to this conversation. The others show that by their last reply. A record thus waits
	 * until all of them have one.
	 */
	async recordBlocked(count: number) {
		const { store } = this.#invocation;
		const { key } = lastOf(this.#messages);
		await settleAll(
			this.runs.attempts.slice(0, count).map(async attempt => {
				const answers = await this.#grader.follow(attempt);
				const { standing } = lastOf(answers);
				if (standing !== 'blocked') return;

				const record = this.#stored.recordBlocked(
					attempt,
					answers.length - 1,
					this.#reachable,
				);
				if (typeof record !== 'undefined') await store.addBlocked(key, record);
			}),
		);
	}
}
