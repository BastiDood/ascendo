import { once, settleAll } from '@ascendo/adapter/settle';

import {
	decide,
	lastOf,
	type ConversationFacts,
	type Gate,
	type Question,
} from '#attempts/index.ts';
import { planScores, tally, type PlannedScore } from '#grading/index.ts';
import { FIRST_WAVE } from '#score/wave.ts';
import { Store, type StoredRecord } from '#store/index.ts';
import type { PlannedConversation, PreparedHarness } from '#suite/index.ts';

/**
 * The IDs of the cases that need a new session on one harness. A second wave depends on scores. The
 * listing cannot predict it. It also counts a Case whose blocking Grader has not scored a stored
 * reply yet.
 */
export async function pendingCases(
	root: string,
	{ harness, graders, conversations }: PreparedHarness,
) {
	const store = new Store(root, harness.id);
	const version = once(async () => await harness.version());

	const pending = new Set<string>();
	await settleAll(
		conversations.map(async planned => {
			if (await isPending(planned)) pending.add(planned.case.id);
		}),
	);
	return pending.values().toArray();

	/** Whether the First Wave of a conversation lacks an Attempt or a message of one. */
	async function isPending({ messages, digests }: PlannedConversation) {
		const scores = await planScores(graders, messages);
		const answers = new StoredAnswers(store, scores, version);
		const [first, ...others] = scores;
		const { key: last } = lastOf(messages);
		const facts = {
			messages: await Promise.all([
				factsOf(first, 0),
				...others.map(async (needed, index) => await factsOf(needed, index + 1)),
			]),
			blocked: await store.readBlocked(last),
			digests,
			gates: answers.gates,
			resumable: answers.resumable,
			own: new Set<string>(),
		} satisfies ConversationFacts<StoredRecord>;
		while (true) {
			const decision = decide(facts, FIRST_WAVE);
			switch (decision.kind) {
				case 'ask':
					// oxlint-disable-next-line no-await-in-loop -- an answer can raise another question
					await answers.answer(decision);
					break;
				case 'decided':
					return decision.slots.some(({ kind }) => kind !== 'finish');
			}
		}

		async function factsOf(scores: readonly PlannedScore[], index: number) {
			const message = messages[index];
			if (typeof message === 'undefined') throw new TypeError(`No message \`${index}\`.`);
			return { scores, chain: await store.readChain(message.key) };
		}
	}
}

/** What the Store alone tells about the replies of one conversation. A missing score blocks nothing. */
class StoredAnswers {
	readonly gates = new Map<string, Gate>();
	readonly resumable = new Map<string, boolean>();
	readonly #store: Store;
	readonly #scores: readonly (readonly PlannedScore[])[];
	/** The current version of the harness. */
	readonly #version: () => Promise<string>;

	constructor(
		store: Store,
		scores: readonly (readonly PlannedScore[])[],
		version: () => Promise<string>,
	) {
		this.#store = store;
		this.#scores = scores;
		this.#version = version;
	}

	async answer({ resume, follow }: Question<StoredRecord>) {
		await settleAll([
			...resume.map(async reply => {
				const data = await this.#store.readResume(reply, {
					version: await this.#version(),
				});
				this.resumable.set(reply.id, typeof data !== 'undefined');
			}),
			...follow.flatMap(attempt =>
				attempt.map(async (reply, index) => {
					this.gates.set(reply.id, await this.#gateOf(reply, this.#scores[index] ?? []));
				}),
			),
		]);
	}

	async #gateOf(reply: StoredRecord, plans: readonly PlannedScore[]) {
		const scores = await Promise.all(plans.map(async plan => await this.#read(reply, plan)));
		return scores.some(score => typeof score !== 'undefined' && score < 1) ? 'blocked' : 'open';
	}

	async #read(reply: StoredRecord, plan: PlannedScore) {
		switch (plan.kind) {
			case 'check': {
				const stored = await this.#store.readScore(reply, plan);
				return stored?.score;
			}
			case 'judge': {
				const stored = await this.#store.readScore(reply, plan);
				return typeof stored === 'undefined' ? stored : tally(stored.verdicts);
			}
		}
	}
}
