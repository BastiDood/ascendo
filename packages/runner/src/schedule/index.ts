import { setImmediate } from 'node:timers/promises';

import { settleAll } from '@ascendo/adapter/settle';
import type { Condition, InterruptedRun, RunRecord } from '@ascendo/reporter';

import type { ReadRun } from '#score/index.ts';

import { demandOf, NOTHING_ASKED, type Demand, type ScheduledCase } from './demand.ts';
import type { AttemptLimits } from './limits.ts';

export { scheduledCases } from './cases.ts';
export type { ScheduledCase };

type Counts = Demand[Condition];

/** The requests accepted by one Conversation in its Condition, keyed by Case ID. */
export interface AttemptDemand {
	readonly runs: Counts;
	/** The last request this Conversation accepted. A busy Conversation can skip intermediate requests. */
	readonly previous: Counts;
}

/** The Cases that share replies in one Condition. */
export interface ScheduledConversation<Run extends ReadRun> {
	readonly condition: Condition;
	readonly cases: readonly string[];
	/** Brings each Case to the Attempts that it needs. Returns every Run of those Attempts. */
	readonly run: (demand: AttemptDemand) => Promise<readonly Run[]>;
}

export interface Schedule<Run extends ReadRun> {
	readonly cases: readonly ScheduledCase[];
	readonly limits: AttemptLimits;
	readonly conversations: readonly ScheduledConversation<Run>[];
	/** Asks for nothing more once it aborts. */
	readonly signal?: AbortSignal;
	/** Includes new Runs that a busy Conversation cannot start yet. */
	readonly onPlanned?: (count: number) => void;
	/** Runs requested while a Conversation was busy that it never got to start. */
	readonly onDeferredStop?: (run: InterruptedRun) => void;
}

const NO_RUNS: readonly never[] = [];

/** A conversation with what it was asked for and what it returned. */
class Lane<Run extends ReadRun> {
	readonly #conversation: ScheduledConversation<Run>;
	#asked: Counts;
	/** A busy Conversation can replace earlier Attempts. Its old Runs are no longer evidence. */
	#runs: readonly Run[] | null = NO_RUNS;

	constructor(conversation: ScheduledConversation<Run>) {
		this.#conversation = conversation;
		this.#asked = NOTHING_ASKED[conversation.condition];
	}

	get cases() {
		return this.#conversation.cases;
	}

	get isBusy() {
		return this.#runs === null;
	}

	get runs() {
		return this.#runs ?? NO_RUNS;
	}

	/** Whether it is idle and `demand` asks for a Run that it was not asked for yet. */
	isDue(demand: Demand) {
		if (this.isBusy) return false;

		const { condition, cases } = this.#conversation;
		return cases.some(id => {
			const next = demand[condition].get(id) ?? 0;
			const last = this.#asked.get(id) ?? 0;
			return next > last;
		});
	}

	async serve(demand: Demand) {
		const previous = this.#asked;
		this.#asked = demand[this.#conversation.condition];
		this.#runs = null;
		this.#runs = await this.#conversation.run({ runs: this.#asked, previous });
	}

	/** The Conversation accounts for every Run through `#asked`, including its own interruptions. */
	*deferred(demand: Demand) {
		const { condition, cases } = this.#conversation;
		for (const id of cases) {
			const last = this.#asked.get(id) ?? 0;
			const requested = demand[condition].get(id) ?? 0;
			for (let attempt = last + 1; attempt <= requested; ++attempt) {
				yield {
					case: id,
					condition,
					attempt,
					status: 'interrupted',
					reason: 'stopped',
				} satisfies InterruptedRun;
			}
		}
	}
}

/**
 * Start each Role at its minimum. A Conversation that finishes can trigger Baseline
 * catch-up or another complete Attempt of its Role without waiting for unrelated Conversations.
 */
export async function schedule<Run extends ReadRun = RunRecord>({
	cases,
	limits,
	conversations,
	signal,
	onPlanned,
	onDeferredStop,
}: Schedule<Run>) {
	const lanes = conversations.map(conversation => new Lane(conversation));
	const shared = sharedRequests(cases, lanes, limits.maxRuns);
	let demand = NOTHING_ASKED;
	let turn: Promise<void> | null = null;
	await advance();
	if (signal?.aborted !== true) return lanes.flatMap(({ runs }) => runs);

	const records: (Run | InterruptedRun)[] = [];
	for (const lane of lanes) {
		for (const run of lane.runs) records.push(run);

		for (const run of lane.deferred(demand)) {
			onDeferredStop?.(run);
			records.push(run);
		}
	}
	return records;

	/** The conversations that end together share one look at the Runs. */
	async function advance() {
		turn ??= ask();
		await turn;
	}

	async function ask() {
		await setImmediate();
		turn = null;
		if (signal?.aborted === true) return;

		const { demand: next, added } = demandOf(
			cases,
			lanes.values().flatMap(({ runs }) => runs),
			limits,
			demand,
			shared?.(demand),
		);
		demand = next;
		if (added > 0) onPlanned?.(added);
		await settleAll(
			lanes
				.filter(lane => lane.isDue(demand))
				.map(async lane => {
					await lane.serve(demand);
					await advance();
				}),
		);
	}
}

/**
 * A new request in a shared Conversation can replace either Role's earlier Attempts.
 * Wait for the actual requests in both Conditions, even if a Vote interrupted one.
 * Once the Targets reach their limit, only Conversations serving Canaries can affect
 * another decision.
 */
function sharedRequests(
	cases: readonly ScheduledCase[],
	lanes: readonly Lane<ReadRun>[],
	maxRuns: number,
) {
	const target = cases.find(({ role }) => role === 'target');
	if (typeof target === 'undefined' || !cases.some(({ role }) => role === 'canary')) return;

	const roles = new Map(cases.values().map(({ id, role }) => [id, role] as const));
	const needed = lanes.filter(({ cases }) => cases.some(id => roles.get(id) === 'canary'));
	if (!needed.some(({ cases }) => cases.some(id => roles.get(id) === 'target'))) return;

	return (requested: Demand) => {
		const active = requested.plugin.get(target.id) === maxRuns ? needed : lanes;
		return active.some(lane => lane.isBusy || lane.isDue(requested)) ? 'waiting' : 'settled';
	};
}
