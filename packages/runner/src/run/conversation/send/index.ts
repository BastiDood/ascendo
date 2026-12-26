import { messageAt, type Message } from '#grading/index.ts';
import type { Invocation } from '#run/invocation.ts';
import { ResumeData } from '#store/resume.ts';
import type { NextMessage, Start } from '#suite/keys.ts';
import type { PlannedConversation } from '#suite/plan.ts';

import { captureSession } from './capture/index.ts';
import { SessionHomes } from './homes.ts';
import { Warmup } from './warmup.ts';

interface SentConversation {
	readonly planned: PlannedConversation;
	/** Where the first message begins. */
	readonly start: Start;
	readonly messages: readonly Message[];
	/** The priority of the message at an index. */
	readonly priorityOf: (message: number) => number;
}

/** Sends the messages of one conversation. Each reply is a stored Session. */
export class MessageSender {
	readonly #invocation: Invocation;
	readonly #conversation: SentConversation;
	readonly #homes: SessionHomes;
	readonly #warmup: Warmup;
	/** What the next message needs by the ID of the Session before it. Absent on another machine. */
	readonly #resumes = new Map<string, Promise<ResumeData | undefined>>();

	constructor(invocation: Invocation, conversation: SentConversation) {
		this.#invocation = invocation;
		this.#conversation = conversation;
		this.#homes = new SessionHomes(invocation.agents);
		this.#warmup = new Warmup(invocation.runs);
	}

	/** `next` is absent for the first message. */
	async send(index: number, next?: NextMessage) {
		const { scheduler, signal } = this.#invocation;
		const {
			planned: { condition },
			start,
			messages,
			priorityOf,
		} = this.#conversation;
		const {
			key,
			case: { prompt, overrides, plugins },
			followed,
		} = messageAt(messages, index);

		// No dependency waits inside the priority queue.
		return await this.#warmup.run(
			async waiting =>
				await scheduler.run(
					priorityOf(index) + waiting,
					signal,
					async () =>
						await captureSession(this.#invocation, {
							chain: key,
							resumable: followed,
							condition,
							message: next ?? { kind: 'first', start },
							prompt,
							overrides,
							plugins,
							paths: this.#homes.next(key),
						}),
				),
		);
	}

	/** The next message can use the directories of the earlier ones again. */
	reserve({ places }: ResumeData) {
		for (const { state } of places) this.#homes.reserve(state);
	}

	async resumeOf(session: string) {
		const { store, directory, versions } = this.#invocation;
		return await this.#resumes.getOrInsertComputed(
			session,
			async () =>
				await ResumeData.open(store.resumeOf(session), {
					invocation: directory,
					version: versions.run,
				}),
		);
	}
}
