import { homedir } from 'node:os';
import { join } from 'node:path';

import type { RateLimit } from '@ascendo/core/harness';
import type { Condition, Role, WaveStop } from '@ascendo/reporter';

import { Store } from '#store/index.ts';
import type { PreparedHarness } from '#suite/index.ts';

import type { EvaluationOptions } from './contract.ts';
import { EvidencePool, FinalWorkspaces, ReplyGrader } from './conversation/grade/index.ts';
import { Conversation, type ConversationParts, type ProgressEvents } from './conversation/index.ts';
import { MessageSender, observedCopies } from './conversation/send/index.ts';
import type { StartStates } from './conversation/starts.ts';
import type { PreparedPin, PreparePin } from './prepare-pin/index.ts';
import { machineNames, Privacy } from './privacy/index.ts';
import { Slots, type Scheduler } from './schedule.ts';
import { RateLimitedError } from './stop.ts';
import { Meter, type StartedHarness } from './usage.ts';
import { runRoles } from './waves.ts';

/** What the harnesses of one Invocation share. */
export interface SharedParts extends Pick<EvaluationOptions, 'root' | 'env'> {
	/** The one directory of the Invocation, which holds a directory for each harness. */
	readonly directory: string;
	readonly starts: StartStates;
	/** Bounds the Sessions and Votes. */
	readonly scheduler: Scheduler;
	/** Bounds the Code Graders. */
	readonly checks: Scheduler;
	/** The conditions whose selected chains replace their stored sessions. */
	readonly refreshed: ReadonlySet<Condition>;
	/** The most runs of each case in each condition that the waves of a role plan, which the mode caps. */
	readonly maxRuns: number;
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
	readonly #shared: Pick<SharedParts, 'maxRuns' | 'failure'>;
	/** A rate limit stops only its own harness. */
	readonly #stop: AbortController;
	readonly #signal: AbortSignal;

	private constructor({
		prepared,
		conversations,
		pin,
		agent,
		judges,
		shared,
		stop,
		signal,
	}: Started) {
		this.prepared = prepared;
		this.conversations = conversations;
		this.pin = pin;
		this.#agent = agent;
		this.#judges = judges;
		this.#shared = shared;
		this.#stop = stop;
		this.#signal = signal;
	}

	/** Starts one harness and reads its pin, so that its runs only wait for slots. */
	static async start(shared: SharedParts, prepared: PreparedHarness) {
		const { root, env, directory, starts, scheduler, checks, refreshed, maxRuns } = shared;
		const { harness, plugins: scoped } = prepared;
		const judge = harness.judge ?? harness;
		const version = harness.version();
		const [runVersion, judgeVersion, pin] = await Promise.all([
			version,
			judge === harness ? version : judge.version(),
			shared.preparePin(prepared),
		]);

		const stop = new AbortController();
		const signal = AbortSignal.any([shared.signal, shared.failure.signal, stop.signal]);
		const host = {
			env,
			onRateLimit(limit: RateLimit) {
				stop.abort(new RateLimitedError(limit));
			},
		};
		const sessions = harness.start(host);
		const agent = { sessions, version: runVersion, meter: new Meter() };
		const judges = {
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
		const slots = new Slots(scheduler, signal);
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
			}),
			grader: new ReplyGrader({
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
			maxRuns,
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
			stop,
			signal,
		});
	}

	get versions() {
		return { run: this.#agent.version, judge: this.#judges.version };
	}

	/** Every session that a stop did not cut off counts, whether its run counts or not. */
	get cost() {
		return { agent: this.#agent.meter.totals, judge: this.#judges.meter.totals };
	}

	/** Aborts with the first failure of any harness or with the rate limit of this one. */
	get stopped() {
		return AbortSignal.any([this.#shared.failure.signal, this.#stop.signal]);
	}

	async run(progress: ProgressEvents) {
		const { maxRuns, failure } = this.#shared;
		const signal = this.#signal;
		const roles = await runRoles({
			conversations: this.conversations,
			maxRuns,
			signal,
			fail(error) {
				if (!signal.aborted) failure.abort(error);
			},
			...progress,
		});

		const waves = new Map<Role, WaveStop>();
		for (const { role, waves: stop } of roles) {
			if (typeof stop !== 'undefined') waves.set(role, stop);
		}
		return { runs: roles.flatMap(({ records }) => records), waves };
	}
}

interface Started extends Pick<HarnessRun, 'prepared' | 'conversations' | 'pin'> {
	readonly agent: StartedHarness;
	readonly judges: StartedHarness;
	readonly shared: Pick<SharedParts, 'maxRuns' | 'failure'>;
	readonly stop: AbortController;
	readonly signal: AbortSignal;
}
