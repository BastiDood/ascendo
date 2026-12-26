import type { Scheduling } from '@ascendo/core/harness';
import type { NonEmptyTuple } from 'type-fest';

import { lastOf, type Attempt, type Gate } from '#attempts/index.ts';
import type { PlannedScore } from '#grading/index.ts';
import type { Store, StoredReply } from '#store/index.ts';
import type { PlannedConversation } from '#suite/index.ts';

import { Answers } from './answers.ts';
import {
	gradesOf,
	type GradeRequest,
	type ReplyGrader,
	type Scored,
	type ScoreWriter,
	type SessionGrades,
} from './grade/index.ts';
import { priorityOf } from './priority.ts';
import type { StartStates } from './starts.ts';

export interface GradingParts {
	readonly store: Pick<Store, 'readScore'>;
	readonly grader: Pick<ReplyGrader, 'grade'>;
	readonly starts: Pick<StartStates, 'workspace'>;
	readonly scheduling: Pick<Scheduling, 'votes'>;
}

/** The grades of an earlier reply with where they leave its Attempt. */
interface Checked {
	readonly gate: Gate;
	readonly grades: SessionGrades;
}

/** The grades of the replies of one conversation. Only a score that the Store lacks reaches the Graders. */
export class ConversationGrades {
	/** The scores that each message needs. */
	readonly scores: Readonly<NonEmptyTuple<readonly PlannedScore[]>>;
	readonly #planned: PlannedConversation;
	readonly #parts: GradingParts;
	/** What the Blocking Graders said about each reply that they checked. */
	readonly #checked = new Answers(({ gate }: Checked) => gate);

	constructor(
		planned: PlannedConversation,
		scores: Readonly<NonEmptyTuple<readonly PlannedScore[]>>,
		parts: GradingParts,
	) {
		this.scores = scores;
		this.#planned = planned;
		this.#parts = parts;
	}

	/** Where each checked reply leaves its Attempt. */
	get gates() {
		return this.#checked.known;
	}

	/** Runs the Blocking Graders of the last of `replies` once. `gates` then tells the result. */
	async check(chains: ScoreWriter, replies: Attempt<StoredReply>) {
		const { id } = lastOf(replies);
		await this.#checked.ask(id, async () => {
			const grades = await this.grade(chains, replies, { kind: 'message', session: id });
			const gate = grades.graders.some(({ score }) => score < 1) ? 'blocked' : 'open';
			return { gate, grades };
		});
	}

	/** Absent for a reply without a Blocking Grader. */
	async checkOf({ id }: Pick<StoredReply, 'id'>) {
		const checked = await this.#checked.get(id);
		return checked?.grades;
	}

	/** Grades the last of `replies`. */
	async grade(chains: ScoreWriter, replies: Attempt<StoredReply>, label: GradeRequest['reply']) {
		const reply = lastOf(replies);
		const plans = this.scores[replies.length - 1] ?? [];
		const stored = await Promise.all(plans.map(async plan => await this.#read(reply, plan)));
		const missing = plans.filter((_, index) => typeof stored[index] === 'undefined');
		const fresh = await this.#compute(chains, replies, missing, label);
		return gradesOf(
			plans.map((plan, index) => {
				const scored = stored[index] ?? fresh.get(plan);
				if (typeof scored === 'undefined') {
					throw new TypeError('A planned score has no value.');
				}
				return scored;
			}),
		);
	}

	async #read(reply: StoredReply, plan: PlannedScore): Promise<Scored | undefined> {
		const { store } = this.#parts;

		switch (plan.kind) {
			case 'check': {
				const value = await store.readScore(reply, plan);
				if (typeof value !== 'undefined') {
					return { kind: 'check', plan, value, reused: true };
				}
				break;
			}
			case 'judge': {
				const value = await store.readScore(reply, plan);
				if (typeof value !== 'undefined') {
					return { kind: 'judge', plan, value, reused: true };
				}
			}
		}
	}

	async #compute(
		chains: ScoreWriter,
		attempt: Attempt<StoredReply>,
		missing: readonly PlannedScore[],
		reply: GradeRequest['reply'],
	) {
		if (missing.length === 0) return new Map<PlannedScore, Scored>();

		const { grader, starts, scheduling } = this.#parts;
		// A Vote can wait for its slot. An edit in the meantime must not change what it reads.
		await starts.workspace(this.#planned.start);
		// Nothing waits for the grades of the last message.
		const isLast = attempt.length === this.#planned.messages.length;
		const downstream = isLast ? 0 : priorityOf(this.#planned, attempt.length, scheduling.votes);
		return await grader.grade(chains, {
			conversation: this.#planned,
			attempt,
			missing,
			downstream,
			reply,
		});
	}
}
