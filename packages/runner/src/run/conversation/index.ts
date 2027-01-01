import { settleAll } from '@ascendo/adapter/settle';
import type { RunRecord } from '@ascendo/reporter';
import { descending } from 'd3-array';

import {
	caseFacts,
	decide,
	endOf,
	missingRecord,
	repliesTo,
	requestsFor,
	Resolver,
	wantedRuns,
	type Decided,
	type Request,
} from '#attempts/index.ts';
import { planScores, type GraderDigests } from '#grading/index.ts';
import type { Reuse } from '#reuse/index.ts';
import type { AttemptDemand } from '#schedule/index.ts';
import type { OpenChains, ResumeData, Store, StoredReply } from '#store/index.ts';
import type { PlannedConversation } from '#suite/index.ts';

import { Answers } from './answers.ts';
import {
	AttemptRunner,
	type AttemptChains,
	type AttemptParts,
	type AttemptState,
	type PendingAttempt,
	type StoredAttempt,
} from './attempt.ts';
import { ConversationGrades, type GradingParts } from './grades.ts';
import { KnownReplies, messageAt, subjectAt, type Facts } from './known.ts';
import { pendingAttempts } from './pending.ts';
import { prioritiesOf, type PriorityAt } from './priority.ts';
import { RunProgress, type ProgressEvents } from './progress.ts';
import { interruptedRun, type UnnumberedRun } from './record.ts';

export type { ProgressEvents };

/** What one step of the Scheduler asks of a conversation. */
export interface ConversationStep extends ProgressEvents, AttemptDemand {
	/** Stops the Invocation. An error that follows a stop is only its consequence. */
	readonly fail: (error: unknown) => void;
}

/** What a conversation does with its Chains under their lock. */
export interface ConversationChains
	extends Disposable, AttemptChains, Pick<OpenChains, 'read' | 'clear' | 'block'> {}

interface ConversationStore extends Pick<Store, 'readScore' | 'readResume'> {
	readonly open: (...args: Parameters<Store['open']>) => Promise<ConversationChains>;
}

/** What the conversations of one harness share. */
export interface ConversationParts extends GradingParts, AttemptParts {
	readonly store: ConversationStore;
	readonly graders: GraderDigests;
	readonly signal: AbortSignal;
}

interface PendingStep {
	readonly requests: readonly Request[];
	readonly progress: ReadonlyMap<number, RunProgress>;
	readonly fail: ConversationStep['fail'];
}

/** Everything that the first step of a conversation prepares. */
interface OpenedConversation extends AttemptState {
	readonly runner: AttemptRunner;
}

/**
 * The conversation of a Root Case with every Case that follows it in one Condition. Each Attempt sends
 * each message at most once. Its Cases share the replies on the way to their own messages. A stored
 * Attempt resumes after the last message that an edit leaves valid. `decide` picks the Attempts that
 * count. This class asks for the ones that are missing.
 */
export class Conversation {
	readonly planned: PlannedConversation;
	/** Why each Case reused its stored Attempts or ran new Sessions. A Case that no step wanted is absent. */
	readonly reuse: ReadonlyMap<string, Reuse>;
	readonly #reuse = new Map<string, Reuse>();
	readonly #parts: ConversationParts;
	readonly #isRefreshed: boolean;
	#opened?: OpenedConversation;

	/** `isRefreshed` replaces the stored Attempts. */
	constructor(planned: PlannedConversation, parts: ConversationParts, isRefreshed: boolean) {
		this.planned = planned;
		this.reuse = this.#reuse;
		this.#parts = parts;
		this.#isRefreshed = isRefreshed;
	}

	/**
	 * Deletes the stored Attempts that this Invocation replaces. It runs before the first step. A
	 * conversation that no step wants would otherwise keep them for a later Invocation.
	 */
	async refresh() {
		if (!this.#isRefreshed) return;

		using chains = await this.#openChains();
		await chains.clear();
	}

	/** Brings each Case to the Runs that the step wants. Returns the record of each one by Case and Attempt. */
	async run(step: ConversationStep) {
		const requests = requestsFor(this.planned.messages, step.runs);
		using resources = new DisposableStack();
		const progress = this.#track(resources, requests, step);

		try {
			const opened = await this.#open();
			using chains = await this.#openChains();
			opened.known.replace(await chains.read());
			const decision = await this.#bring(opened, chains, {
				requests,
				progress,
				fail: step.fail,
			});
			// Publish Blocked records only after all prerequisite Evidence has closed.
			if (typeof decision !== 'undefined') {
				await recordBlocked(chains, opened.known.facts, decision);
			}
		} catch (error) {
			step.fail(error);
		}
		return await this.#recorded(requests);
	}

	/** The progress of each Case by the index of its message. */
	#track(resources: DisposableStack, requests: Iterable<Request>, step: ConversationStep) {
		const progress = new Map<number, RunProgress>();
		for (const { runs } of requests) {
			for (const [index, count] of runs) {
				const subject = subjectAt(this.planned, index);
				const before = step.previous.get(subject.case.id) ?? 0;
				progress.set(
					index,
					resources.use(
						new RunProgress({ runs: count, before }, step, attempt =>
							interruptedRun(subject, attempt),
						),
					),
				);
			}
		}
		return progress;
	}

	/** Runs what the Store lacks. The reads of a new Session can rule out stored Attempts. */
	async #bring(
		opened: OpenedConversation,
		chains: ConversationChains,
		{ requests, progress, fail }: PendingStep,
	) {
		const { starts, signal, opening } = this.#parts;
		const { known, runner, grades } = opened;
		await using cleanup = new AsyncDisposableStack();
		cleanup.defer(async () => await grades.drain());
		const resolver = this.#resolverOf(opened, chains, progress);

		while (!signal.aborted) {
			// oxlint-disable-next-line no-await-in-loop -- each pass depends on the Sessions of the last one
			const decision = await resolver.resolve(requests);
			this.#recordReuse(decision);

			const { facts } = known;
			const pending = pendingAttempts(
				wantedRuns(decision.chosen),
				runner.isRecorded.bind(runner, facts),
			);
			if (pending.length === 0) return decision;
			// The Attempts of this pass would only add Runs to a report without a Verdict.
			if (opening.aborted) break;

			// A replaced Attempt had finished already. Another one takes its place.
			for (const [index, own] of progress) {
				const { length } = pending.filter(({ cases }) => cases.has(index));
				own.require(length);
			}

			if (pending.some(attempt => needsSession(attempt))) {
				// Copy the Workspace before a Session waits for its slot. A later edit then changes nothing.
				// oxlint-disable-next-line no-await-in-loop -- each pass depends on the decision before it
				await starts.workspace(this.planned.start);
			}

			// oxlint-disable-next-line no-await-in-loop -- each pass depends on the decision before it
			await settleAll(
				pending.map(async attempt => {
					await runner.run(chains, attempt, {
						fail,
						finish(index, record) {
							progress.get(index)?.finish(record);
						},
					});
				}),
			);
		}
	}

	async #openChains() {
		const { store, signal } = this.#parts;
		const [{ key }, ...others] = this.planned.messages;
		return await store.open([key, ...others.map(({ key }) => key)], signal);
	}

	async #open() {
		if (typeof this.#opened !== 'undefined') return this.#opened;

		const { planned } = this;
		const { graders } = this.#parts;
		const scores = await planScores(graders, planned.messages);
		const grades = new ConversationGrades(planned, scores, this.#parts);
		const resumes = new Answers((data: ResumeData | undefined) => typeof data !== 'undefined');
		const state = {
			planned,
			grades,
			resumes,
			known: new KnownReplies({
				planned,
				scores,
				gates: grades.gates,
				resumable: resumes.known,
			}),
		} satisfies AttemptState;
		this.#opened = { ...state, runner: new AttemptRunner(this.#parts, state) };
		return this.#opened;
	}

	/** It runs a Blocking Grader whose score the Store lacks. */
	#resolverOf(
		{ known, grades, resumes }: OpenedConversation,
		chains: ConversationChains,
		requested: ReadonlyMap<number, RunProgress>,
	) {
		const { store, sender, scheduling } = this.#parts;
		const { planned } = this;
		let priorityAt: PriorityAt | undefined;
		return new Resolver(() => known.facts, {
			async resume(reply) {
				await resumes.ask(reply.id, async () => await sender.resumeOf(store, reply));
			},
			async gate(index, replies) {
				priorityAt ??= prioritiesOf(planned.messages, scheduling.votes, requested);
				const { after } = priorityAt(index);
				await grades.check(chains, {
					message: messageAt(planned, index),
					replies,
					downstream: after,
				});
			},
		});
	}

	/** The first decision of the Invocation tells it. */
	#recordReuse({ reuse }: Pick<Decided<StoredReply>, 'reuse'>) {
		for (const [index, reason] of reuse) {
			const {
				case: { id },
			} = messageAt(this.planned, index);
			if (!this.#reuse.has(id)) {
				this.#reuse.set(id, this.#isRefreshed ? { type: 'forced' } : reason);
			}
		}
	}

	/** The Runs of the step in the order of their Attempts. */
	async #recorded(requests: readonly Request[]) {
		// A stop can come before the first step prepared anything.
		if (typeof this.#opened === 'undefined') {
			return requests.flatMap(request => numbered(this.planned, request, []).toArray());
		}

		const { known, runner } = this.#opened;
		const { facts } = known;
		// It can also leave questions open. An Attempt without the answer then has no record either.
		const { chosen } = decide(facts, requests);
		const recorded = await Promise.all(
			chosen.map(async ({ request, attempts }) => {
				const records = await Promise.all(
					attempts.map(async attempt => await recordsOf(runner, facts, request, attempt)),
				);
				return numbered(this.planned, request, records).toArray();
			}),
		);
		return recorded.flat();
	}
}

/** The finished Runs of one Attempt by the index of the message of the Case. */
type AttemptRecords = ReadonlyMap<number, UnnumberedRun>;

async function recordsOf(
	runner: AttemptRunner,
	facts: Facts,
	{ runs }: Pick<Request, 'runs'>,
	attempt: StoredAttempt,
) {
	const records = new Map<number, UnnumberedRun>();
	await Promise.all(
		runs.keys().map(async index => {
			const record = await runner.recordOf(facts, index, attempt);
			if (typeof record !== 'undefined') records.set(index, record);
		}),
	);
	return records satisfies AttemptRecords;
}

/**
 * Every Case reads the same Attempt under the same number. After a stop, the Attempts that more Cases
 * finished come first. A Verdict reads only the ones that every Case finished.
 */
function* numbered(
	planned: PlannedConversation,
	{ runs }: Pick<Request, 'runs'>,
	recorded: readonly AttemptRecords[],
) {
	const isComplete = runs
		.entries()
		.every(([index, count]) => recorded.slice(0, count).every(records => records.has(index)));
	const ordered = isComplete
		? recorded
		: recorded.toSorted(({ size: a }, { size: b }) => descending(a, b));
	for (const [index, count] of runs) {
		const subject = subjectAt(planned, index);
		for (let place = 0; place < count; ++place) {
			const record = ordered[place]?.get(index);
			const attempt = place + 1;
			yield (
				typeof record === 'undefined'
					? interruptedRun(subject, attempt)
					: { ...record, attempt }
			) satisfies RunRecord;
		}
	}
}

/** A Session has to answer a message of the Attempt. */
function needsSession({ stored, cases }: PendingAttempt) {
	return typeof stored === 'undefined' || !cases.keys().every(index => stored.has(index));
}

/** Another machine cannot continue the Blocked Attempts. The others show by their last reply where they belong. */
async function recordBlocked(
	chains: Pick<ConversationChains, 'block'>,
	facts: Facts,
	{ chosen }: Pick<Decided<StoredReply>, 'chosen'>,
) {
	const writes: Promise<void>[] = [];
	for (const { index, attempt } of wantedRuns(chosen)) {
		if (typeof attempt === 'undefined') continue;

		const view = caseFacts(facts, index);
		const replies = repliesTo(attempt, view.path);
		const {
			standing,
			replies: { length },
		} = endOf(view, replies);
		if (standing !== 'blocked') continue;

		const record = missingRecord(view, replies, length - 1);
		if (typeof record !== 'undefined') writes.push(chains.block(index, record));
	}
	await settleAll(writes);
}
