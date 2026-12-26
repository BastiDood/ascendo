import type { GraderOutcome } from '@ascendo/reporter';
import type { NonEmptyTuple, Writable } from 'type-fest';

import {
	lastOf,
	type Attempt,
	type StoredAttempt,
	type StoredAttempts,
} from '#run/attempts/index.ts';
import type { Start } from '#run/chain.ts';
import type { Case } from '#run/discover/index.ts';
import { blockedGrades, type GradedReply } from '#run/grade/index.ts';
import type { Invocation } from '#run/invocation.ts';
import type { PlannedConversation } from '#run/plan/index.ts';
import { isBlocked, messageAt, type Message } from '#run/scores.ts';
import type { StoredEntry } from '#run/store.ts';

import { SessionGrader, type SessionGrades } from './session.ts';

/** Where a reply leaves its Attempt. Only an `open` one gets another message. */
type Standing = 'open' | FinalStanding;
type FinalStanding = 'completed' | 'blocked' | 'errored';

/** One answered message of an Attempt. */
export interface Answer {
	readonly case: Case;
	readonly entry: StoredEntry;
	readonly start: Start;
	/** This Invocation ran the Session. */
	readonly own: boolean;
	/** Where this reply leaves the Attempt. */
	readonly standing: Standing;
	/** The grades that decide whether the next message follows. Empty for the last message. */
	readonly checks: readonly GraderOutcome[];
	readonly judgeSessions: SessionGrades['judgeSessions'];
	readonly judgeVersions: SessionGrades['judgeVersions'];
}

/** An Attempt that ended with the grades of its Case. */
export interface GradedAttempt {
	readonly standing: FinalStanding;
	readonly answers: Attempt<Answer>;
	readonly graders: readonly GraderOutcome[];
}

type Gate = Pick<Answer, 'checks' | 'judgeSessions' | 'judgeVersions'>;

interface GradedConversation {
	readonly planned: PlannedConversation;
	/** Where the first message begins. */
	readonly start: Start;
	readonly messages: readonly Message[];
	readonly stored: StoredAttempts;
	/** The priority of the message at an index. */
	readonly priorityOf: (message: number) => number;
}

/** Grades the replies of each Attempt. A blocking Grader decides whether the next message follows. */
export class AttemptGrader {
	readonly #invocation: Invocation;
	readonly #conversation: GradedConversation;
	readonly #gates = new Map<string, Promise<Gate>>();

	constructor(invocation: Invocation, conversation: GradedConversation) {
		this.#invocation = invocation;
		this.#conversation = conversation;
	}

	/** Only a reply to the message of the Case itself has Graders to run. */
	async grade(sessions: StoredAttempt, attempt: number): Promise<GradedAttempt> {
		const { messages, planned } = this.#conversation;
		const answers = await this.follow(sessions);
		const last = lastOf(answers);
		const { standing } = last;
		switch (standing) {
			case 'open':
				throw new TypeError(`\`${last.entry.id}\` awaits a message.`);
			case 'blocked':
				return {
					standing,
					answers,
					graders: blockedGrades(planned.case, last.case.id),
				};
			case 'errored':
				if (answers.length < messages.length) {
					return { standing, answers, graders: [] };
				}
				break;
			case 'completed':
				break;
		}

		const { graders, ...judged } = await this.#gradeReply(
			answers.length - 1,
			last.entry,
			last.start,
			{ kind: 'run', attempt },
		);
		return { standing, answers: withLast(answers, { ...last, ...judged }), graders };
	}

	/** Checks the replies of an Attempt up to the first one that ends it. */
	async follow([first, ...others]: StoredAttempt) {
		let last = await this.#answer(0, first, this.#conversation.start);
		const answers: Writable<NonEmptyTuple<Answer>> = [last];
		for (const [index, entry] of others.entries()) {
			if (last.standing !== 'open') break;

			const start = last.start.after(last.entry);
			// oxlint-disable-next-line no-await-in-loop -- a blocked reply ends the Attempt
			last = await this.#answer(index + 1, entry, start);
			answers.push(last);
		}
		return answers satisfies Attempt<Answer>;
	}

	async #answer(index: number, entry: StoredEntry, start: Start): Promise<Answer> {
		const { messages, stored } = this.#conversation;
		const { case: owner, followed } = messageAt(messages, index);
		const answer = { case: owner, entry, start, own: stored.owns(entry.id) };
		const ungraded = { ...answer, checks: [], judgeSessions: [], judgeVersions: [] };

		// An errored Session has no reply to check.
		if (!entry.completed) return { ...ungraded, standing: 'errored' };

		// The Graders of the last message score the Run.
		if (!followed) return { ...ungraded, standing: 'completed' };

		const gate = await this.#gates.getOrInsertComputed(entry.id, async () => {
			const { graders: checks, ...judged } = await this.#gradeReply(index, entry, start, {
				kind: 'message',
				session: entry.id,
			});
			return { checks, ...judged };
		});
		const standing = isBlocked(gate.checks.map(({ score }) => score)) ? 'blocked' : 'open';
		return { ...answer, ...gate, standing };
	}

	async #gradeReply(index: number, entry: StoredEntry, start: Start, reply: GradedReply) {
		const {
			messages,
			planned: { condition },
			priorityOf,
		} = this.#conversation;
		const { case: subject, scores, followed } = messageAt(messages, index);
		const grader = new SessionGrader({
			invocation: this.#invocation,
			scores,
			// Nothing waits for the grades of the last message.
			downstream: followed ? priorityOf(index + 1) : 0,
			entry,
			start,
			run: { case: subject.id, condition, reply },
		});
		return await grader.grade();
	}
}

function withLast<Item>([first, ...others]: Attempt<Item>, last: Item): Attempt<Item> {
	return others.length === 0 ? [last] : [first, ...others.slice(0, -1), last];
}
