import { setImmediate } from 'node:timers/promises';

import { settleAll } from '@ascendo/adapter/settle';
import type { Condition, RunRecord } from '@ascendo/reporter';

import type { ReadRun } from '#score/index.ts';

import { demandOf, NOTHING_ASKED, type Demand, type ScheduledCase } from './demand.ts';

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
	/** The most Attempts of each Case in each Condition. */
	readonly limit: number;
	readonly conversations: readonly ScheduledConversation<Run>[];
	/** Asks for nothing more once it aborts. */
	readonly signal?: AbortSignal;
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
}

/**
 * Gives each Role one more Attempt of all its Cases at a time until its Verdict is known. It looks at the
 * Runs again after each conversation. A Role thus never waits for the other one. A demand depends only
 * on complete Attempts and on a loss of credit, which no later Run takes back. The order in which the
 * conversations end therefore changes no demand.
 */
export async function schedule<Run extends ReadRun = RunRecord>({
	cases,
	limit,
	conversations,
	signal,
}: Schedule<Run>) {
	const lanes = conversations.map(conversation => new Lane(conversation));
	let demand = NOTHING_ASKED;
	let turn: Promise<void> | null = null;
	await advance();
	return lanes.flatMap(({ runs }) => runs);

	/** The conversations that end together share one look at the Runs. */
	async function advance() {
		turn ??= ask();
		await turn;
	}

	async function ask() {
		await setImmediate();
		turn = null;
		if (signal?.aborted === true) return;

		demand = demandOf(
			cases,
			lanes.values().flatMap(({ runs }) => runs),
			limit,
			demand,
		);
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
