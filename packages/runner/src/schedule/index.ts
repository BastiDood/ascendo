import { setImmediate } from 'node:timers/promises';

import { settleAll } from '@ascendo/adapter/settle';
import type { Condition, InterruptedRun, RunRecord } from '@ascendo/reporter';

import type { ReadRun } from '#score/index.ts';

import { demandOf, NOTHING_ASKED, type Demand, type ScheduledCase } from './demand.ts';
import type { AttemptLimits } from './limits.ts';

export { scheduledCases } from './cases.ts';
export type { ScheduledCase };

/** The Attempts that each Case needs by its ID. Those that ran already count too. */
export type AttemptDemand = Demand[Condition];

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

/** A conversation with what it was asked for and what it returned. */
class Lane<Run extends ReadRun> {
	readonly #conversation: ScheduledConversation<Run>;
	#asked: AttemptDemand;
	#isBusy = false;
	#runs: readonly Run[] = [];

	constructor(conversation: ScheduledConversation<Run>) {
		this.#conversation = conversation;
		this.#asked = NOTHING_ASKED[conversation.condition];
	}

	get runs() {
		return this.#runs;
	}

	/** Whether it is idle and `demand` asks for a Run that it was not asked for yet. */
	isDue(demand: Demand) {
		if (this.#isBusy) return false;

		const { condition, cases } = this.#conversation;
		return cases.some(id => {
			const next = demand[condition].get(id) ?? 0;
			const last = this.#asked.get(id) ?? 0;
			return next > last;
		});
	}

	async serve(demand: Demand) {
		this.#isBusy = true;
		this.#asked = demand[this.#conversation.condition];
		this.#runs = await this.#conversation.run(this.#asked);
		this.#isBusy = false;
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
 * catch-up or another complete Attempt of its Role without waiting for the other Role.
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
