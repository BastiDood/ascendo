import { homedir } from 'node:os';
import { join } from 'node:path';

import { settleAll } from '@ascendo/adapter/settle';
import type { RateLimit } from '@ascendo/core/harness';
import type { Condition } from '@ascendo/reporter';

import { schedule, type ScheduledCase } from '#schedule/index.ts';
import type { AttemptLimits } from '#schedule/limits.ts';
import { Store } from '#store/index.ts';
import type { PreparedHarness } from '#suite/index.ts';

import type { EvaluationOptions } from './contract.ts';
import { EvidencePool, FinalWorkspaces, ReplyGrader } from './conversation/grade/index.ts';
import { Conversation, type ConversationParts, type ProgressEvents } from './conversation/index.ts';
import { MessageSender, observedCopies } from './conversation/send/index.ts';
import type { StartStates } from './conversation/starts.ts';
import type { PreparedPin, PreparePin } from './prepare-pin/index.ts';
import { machineNames, Privacy } from './privacy/index.ts';
import { Slots, type SlotQueue } from './slots.ts';
import { RateLimitedError, stopOf } from './stop.ts';
import { Meter, type StartedHarness } from './usage.ts';

/** What the harnesses of one Invocation share. */
export interface SharedParts extends Pick<EvaluationOptions, 'root' | 'env'> {
	/** The one directory of the Invocation, which holds a directory for each harness. */
	readonly directory: string;
	/** The selected Cases. Every harness runs all of them. */
	readonly cases: readonly ScheduledCase[];
	readonly starts: StartStates;
	/** Bounds the Sessions and Votes. */
	readonly sessions: SlotQueue;
	/** Bounds the Code Graders. */
	readonly checks: SlotQueue;
	/** The conditions whose selected chains replace their stored sessions. */
	readonly refreshed: ReadonlySet<Condition>;
	readonly limits: AttemptLimits;
	readonly preparePin: PreparePin;
	/** The interrupt of the caller. */
	readonly signal: AbortSignal;
	/** A failure in user code or in Ascendo stops every harness. */
	readonly failure: AbortController;
}

/** One harness of the Invocation. It has its own Store, stop, spending, and Pin. */
export class HarnessRun {
	readonly prepared: PreparedHarness;
	readonly conversations: readonly Conversation[];
	readonly pin: PreparedPin;
	readonly #agent: StartedHarness;
	readonly #judges: StartedHarness;
	readonly #shared: Pick<SharedParts, 'cases' | 'limits' | 'failure' | 'signal'>;
	/** Aborts with the first reason that stops this harness. */
	readonly #signal: AbortSignal;
	/** Aborts when a Session errored. No other Attempt starts then. */
	readonly #opening: AbortSignal;

	private constructor({
		prepared,
		conversations,
		pin,
		agent,
		judges,
		shared,
		signal,
		opening,
	}: Started) {
		this.prepared = prepared;
		this.conversations = conversations;
		this.pin = pin;
		this.#agent = agent;
		this.#judges = judges;
		this.#shared = shared;
		this.#signal = signal;
		this.#opening = opening;
	}

	/** Starts one harness and reads its pin, so that its runs only wait for slots. */
	static async start(shared: SharedParts, prepared: PreparedHarness) {
		const { root, env, directory, starts, sessions: queue, checks, refreshed } = shared;
		const { harness, plugins: scoped } = prepared;
		const judge = harness.judge ?? harness;
		const version = harness.version();
		const [runVersion, judgeVersion, pin] = await Promise.all([
			version,
			judge === harness ? version : judge.version(),
			shared.preparePin(prepared),
		]);

		// A rate limit stops only its own harness.
		const limited = new AbortController();
		const signal = AbortSignal.any([shared.signal, shared.failure.signal, limited.signal]);
		const host = {
			directory,
			env,
			onRateLimit(limit: RateLimit) {
				limited.abort(new RateLimitedError(limit));
			},
		};
		const sessions = harness.start(host);
		const agent = { sessions, version: runVersion, meter: new Meter() };
		const judges = {
			maxRetries: judge.voting?.maxRetries ?? 1,
			sessions: judge === harness ? sessions : judge.start(host),
			version: judgeVersion,
			meter: new Meter(),
		};

		const machine = { host: homedir(), project: root };
		const names = machineNames();
		const privacy = new Privacy(directory, { ...machine, spell: sessions.spell }, names);
		const votePrivacy = new Privacy(
			directory,
			{ ...machine, spell: judges.sessions.spell },
			names,
		);

		const homes = join(directory, harness.id);
		const slots = new Slots(queue, signal);
		const opening = new AbortController();
		const plugins = observedCopies(scoped);
		const scheduling = {
			runs: harness.scheduling?.runs ?? 'first-then-parallel',
			votes: judge.scheduling?.votes ?? 'first-then-parallel',
		} as const;
		const parts: ConversationParts = {
			store: new Store(root, harness.id, {
				session: privacy.restore,
				score: votePrivacy.restore,
			}),
			graders: prepared.graders,
			sender: new MessageSender({
				agent,
				slots,
				homes: join(homes, '+agents'),
				starts,
				privacy,
				plugins,
				directory,
				opening,
			}),
			grader: new ReplyGrader({
				failure: shared.failure,
				judges,
				order: scheduling.votes,
				slots,
				homes: join(homes, '+judges'),
				evidence: new EvidencePool(
					new Slots(checks, signal),
					harness.runtime,
					privacy.restore,
					new FinalWorkspaces(join(homes, '+finals'), starts),
				),
				privacy: votePrivacy,
			}),
			starts,
			records: {
				root,
				harness: harness.id,
				plugins,
				versions: { run: runVersion, judge: judgeVersion },
			},
			scheduling,
			opening: opening.signal,
			signal,
		};
		return new HarnessRun({
			prepared,
			conversations: prepared.conversations.map(
				planned => new Conversation(planned, parts, refreshed.has(planned.condition)),
			),
			pin,
			agent,
			judges,
			shared,
			signal,
			opening: opening.signal,
		});
	}

	get versions() {
		return { run: this.#agent.version, judge: this.#judges.version };
	}

	/** Every session that a stop did not cut off counts, whether its run counts or not. */
	get cost() {
		return { agent: this.#agent.meter.totals, judge: this.#judges.meter.totals };
	}

	/** Absent when nothing stopped this harness. */
	get stopped() {
		return stopOf(this.#signal, this.#shared.signal);
	}

	/** Runs what the Verdicts and the requirements of the Cases need. The Runs keep the order of the plan. */
	async run(progress: ProgressEvents) {
		const { cases, limits, failure } = this.#shared;
		const signal = this.#signal;

		try {
			await settleAll(this.conversations.map(async own => await own.refresh()));
		} catch (error) {
			fail(error);
		}

		return await schedule({
			cases,
			limits,
			conversations: this.conversations.map(conversation => {
				const { condition, messages } = conversation.planned;
				return {
					condition,
					cases: messages.map(({ case: { id } }) => id),
					run: async demand => await conversation.run({ ...progress, ...demand, fail }),
				};
			}),
			signal: AbortSignal.any([signal, this.#opening]),
			onPlanned: progress.onPlanned,
			onDeferredStop: progress.onFinished,
		});

		/** An error that follows a stop is only its consequence. */
		function fail(error: unknown) {
			if (!signal.aborted) failure.abort(error);
		}
	}
}

interface Started extends Pick<HarnessRun, 'prepared' | 'conversations' | 'pin'> {
	readonly agent: StartedHarness;
	readonly judges: StartedHarness;
	readonly shared: Pick<SharedParts, 'cases' | 'limits' | 'failure' | 'signal'>;
	readonly signal: AbortSignal;
	readonly opening: AbortSignal;
}
