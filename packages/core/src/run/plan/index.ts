import type { Writable } from 'type-fest';

import type { Condition } from '#run/condition.ts';

export interface PlannedTurn {
	readonly parent?: this;
}

export interface PlannedCase {
	readonly judges: { readonly length: number };
	readonly continues?: PlannedTurn;
}

export type TurnOf<Case extends PlannedCase> = NonNullable<Case['continues']>;

export interface JobPlan<Case> {
	readonly cases: readonly Case[];
	readonly conditions: readonly Condition[];
	readonly runs: number;
}

export interface TurnJob<Turn> {
	readonly turn: Turn;
	readonly condition: Condition;
	readonly parent?: TurnJob<Turn>;
	/** 1 for the first turn of a conversation. */
	readonly depth: number;
	readonly priority: number;
}

export interface AttemptJob<Case extends PlannedCase> {
	readonly case: Case;
	readonly condition: Condition;
	readonly attempt: number;
	readonly turn?: TurnJob<TurnOf<Case>>;
	readonly priority: number;
	/** A vote waits for the session of its attempt, so it sits one level deeper. */
	readonly votePriority: number;
}

interface ConditionPlan<Turn> {
	readonly condition: Condition;
	readonly jobs: Map<Turn, Writable<TurnJob<Turn>>>;
}

// The chain length decides; the depth only breaks ties, so it must stay below this weight.
const CHAIN = 1000;

/** The first vote of a judge runs alone, and the others follow it, so judging takes two steps of a chain. */
const JUDGE_STEPS = 2;

/**
 * Sessions on the longest chain start first, and the deeper session wins a tie, so that a deep
 * conversation does not finish last.
 */
export function planJobs<Case extends PlannedCase>({ cases, conditions, runs }: JobPlan<Case>) {
	return conditions.flatMap(condition => {
		const plan: ConditionPlan<TurnOf<Case>> = {
			condition,
			jobs: new Map<TurnOf<Case>, Writable<TurnJob<TurnOf<Case>>>>(),
		};
		return cases.flatMap(evalCase => attemptsOf(plan, evalCase, runs));
	});
}

function attemptsOf<Case extends PlannedCase>(
	plan: ConditionPlan<TurnOf<Case>>,
	evalCase: Case,
	runs: number,
) {
	const judged = evalCase.judges.length > 0 ? JUDGE_STEPS : 0;
	const turn = continuedJob(plan, evalCase, judged);
	const depth = typeof turn === 'undefined' ? 1 : turn.depth + 1;
	const chain = depth + judged;

	return Array.from({ length: runs }, (_, index) => {
		const job: Writable<AttemptJob<Case>> = {
			case: evalCase,
			condition: plan.condition,
			attempt: index + 1,
			priority: priorityOf(chain, depth),
			votePriority: priorityOf(chain, depth + 1),
		};
		if (typeof turn !== 'undefined') job.turn = turn;
		return job;
	});
}

function continuedJob<Case extends PlannedCase>(
	plan: ConditionPlan<TurnOf<Case>>,
	{ continues }: Case,
	judged: number,
) {
	if (typeof continues === 'undefined') return;

	const job = jobOf(plan, continues);
	raise(plan, continues, job.depth + 1 + judged);
	return job;
}

/** Every turn before a case lies on the case's chain. */
function raise<Turn extends PlannedTurn>(plan: ConditionPlan<Turn>, turn: Turn, chain: number) {
	let current = turn;
	while (true) {
		const job = jobOf(plan, current);
		job.priority = Math.max(job.priority, priorityOf(chain, job.depth));

		const { parent } = current;
		if (typeof parent === 'undefined') return;
		current = parent;
	}
}

/** One job per turn and condition, however many cases continue the turn. */
function jobOf<Turn extends PlannedTurn>(
	plan: ConditionPlan<Turn>,
	turn: Turn,
): Writable<TurnJob<Turn>> {
	const known = plan.jobs.get(turn);
	if (typeof known !== 'undefined') return known;

	const job: Writable<TurnJob<Turn>> = { turn, condition: plan.condition, depth: 1, priority: 0 };
	const { parent } = turn;
	if (typeof parent !== 'undefined') {
		const parentJob = jobOf(plan, parent);
		job.parent = parentJob;
		job.depth = parentJob.depth + 1;
	}
	plan.jobs.set(turn, job);
	return job;
}

function priorityOf(chain: number, depth: number) {
	return chain * CHAIN + depth;
}
