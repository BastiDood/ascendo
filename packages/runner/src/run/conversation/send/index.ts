import type { Writable } from 'type-fest';

import { loadedPlugins } from '#plugins/index.ts';
import type { StartStates } from '#run/conversation/starts.ts';
import type { Privacy } from '#run/privacy/index.ts';
import type { Slots } from '#run/slots.ts';
import type { StartedHarness } from '#run/usage.ts';
import type { OpenChains, ResumeData, Store, StoredReply } from '#store/index.ts';
import type { PlannedConversation } from '#suite/index.ts';

import { capture } from './capture/index.ts';
import type { ObservedCopy } from './capture/observe/index.ts';
import { SessionHomes } from './homes.ts';
import { launch, type Launch } from './launch/index.ts';

export { observedCopies } from './capture/observe/index.ts';
export type { ObservedCopy };

/** The reply that a message follows with what the harness needs to continue it. */
export interface Previous {
	readonly reply: StoredReply;
	readonly resume: ResumeData;
}

export interface NextMessage {
	readonly index: number;
	/** Absent for the first message. */
	readonly previous?: Previous;
	/** The Sessions and Votes that wait for the reply. */
	readonly priority: number;
	/** The Attempt sent no message yet. An Errored Run keeps it from starting. */
	readonly starts: boolean;
}

interface SenderParts {
	readonly agent: StartedHarness;
	readonly slots: Slots;
	/** Holds the homes of the Sessions. */
	readonly homes: string;
	readonly starts: StartStates;
	readonly privacy: Privacy;
	/** Every plugin of the plugin source by name. */
	readonly plugins: ReadonlyMap<string, ObservedCopy>;
	/** The temporary directory of the Invocation. A stored history names files in it. */
	readonly directory: string;
	/** Aborts once a Session errored. The report has no Verdict then. No other Attempt starts. */
	readonly opening: AbortController;
}

/** Sends messages to one harness. Each reply is a stored Session. */
export class MessageSender {
	readonly #agent: StartedHarness;
	readonly #slots: Slots;
	readonly #homes: SessionHomes;
	readonly #starts: StartStates;
	readonly #privacy: Privacy;
	readonly #plugins: ReadonlyMap<string, ObservedCopy>;
	/** What the next message of another Invocation depends on. */
	readonly #context: { readonly invocation: string; readonly version: string };
	readonly #opening: AbortController;

	constructor({
		agent,
		slots,
		homes,
		starts,
		privacy,
		plugins,
		directory,
		opening,
	}: SenderParts) {
		this.#opening = opening;
		this.#agent = agent;
		this.#slots = slots;
		this.#homes = new SessionHomes(homes);
		this.#starts = starts;
		this.#privacy = privacy;
		this.#plugins = plugins;
		this.#context = { invocation: directory, version: agent.version };
	}

	/** Only the holder of the lock stores a Session. */
	async send(
		chains: Pick<OpenChains, 'add' | 'lose'>,
		conversation: PlannedConversation,
		{ index, previous, priority, starts }: NextMessage,
	) {
		const {
			condition,
			messages,
			messages: [root],
		} = conversation;
		const message = messages[index];
		if (typeof message === 'undefined') throw new TypeError(`No message \`${index}\`.`);

		const plugins = loadedPlugins(this.#plugins, condition, root.case.plugins);
		// No dependency waits inside the priority queue.
		return await this.#slots.run(
			priority,
			async () => {
				let hasLostReasoning = false;
				const reply = await chains.add(index, async staged => {
					// The home and the databases stay open through the last write of the Store.
					await using resources = new AsyncDisposableStack();
					const job: Writable<Launch> = {
						conversation,
						message,
						plugins,
						paths: this.#homes.next(message.key),
						logs: staged.logs,
						signal: this.#slots.signal,
					};
					if (typeof previous !== 'undefined') job.resume = previous.resume;

					const startedAt = Temporal.Now.instant().toString();
					const launched = await launch(resources, this.#agent, this.#starts, job);
					const { lostReasoning = false } = launched.agent.outcome;
					// The next Invocation then starts a new Attempt.
					if (lostReasoning && typeof previous !== 'undefined') {
						hasLostReasoning = true;
						await chains.lose(previous.reply);
					}
					return await capture(staged, this.#agent, this.#privacy, {
						...job,
						launched,
						startedAt,
						previous,
						context: this.#context,
						isFollowed: message.isFollowed,
					});
				});
				// The next Session takes the slot as soon as this task ends. After a change of the account,
				// every older history loses its reasoning. One Invocation must find all of them.
				const ends = !reply.completed && !hasLostReasoning;
				if (ends && !this.#opening.signal.aborted) {
					this.#opening.abort(new Error('A Session errored. No other Attempt starts.'));
				}
				return reply;
			},
			starts ? this.#opening.signal : this.#slots.signal,
		);
	}

	/** What the message after a reply continues. Absent on another machine. */
	async resumeOf(store: Pick<Store, 'readResume'>, reply: StoredReply) {
		const resume = await store.readResume(reply, this.#context);
		// The next message can use the directories of the earlier ones again.
		if (typeof resume !== 'undefined') {
			for (const { state } of resume.places) this.#homes.reserve(state);
		}
		return resume;
	}
}
