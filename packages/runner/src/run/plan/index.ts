import { compareCodeUnits } from '@ascendo/adapter/order';
import type { Scheduling } from '@ascendo/core/harness';
import type { Writable } from 'type-fest';

import type { Condition } from '#run/condition.ts';
import { digestValue } from '#run/digest/index.ts';
import type { Role } from '#run/role.ts';
import { voteSteps } from '#run/schedule.ts';
import { FIRST_WAVE } from '#run/wave.ts';

export interface PlannedTurn {
	readonly parent?: this;
}

export interface PlannedCase {
	readonly judges: readonly { readonly frontMatter: { readonly votes: number } }[];
	readonly continues?: PlannedTurn;
}

export type TurnOf<Case extends PlannedCase> = NonNullable<Case['continues']>;

export interface ChainPlan<Case> {
	readonly cases: readonly Case[];
	readonly voteOrder?: Scheduling['votes'];
	readonly conditions: readonly Condition[];
}

export interface TurnJob<Turn> {
	readonly turn: Turn;
	readonly condition: Condition;
	readonly parent?: TurnJob<Turn>;
	/** 1 for the first turn of a conversation. */
	readonly depth: number;
	readonly priority: number;
}

/** What every attempt of one case in one condition shares: its turn and its priorities. */
export interface Chain<Case extends PlannedCase> {
	readonly case: Case;
	readonly condition: Condition;
	readonly turn?: TurnJob<TurnOf<Case>>;
	readonly priority: number;
	/** A vote waits for the session of its attempt. It thus sits one level deeper. */
	readonly votePriority: number;
	readonly voteOrder: Scheduling['votes'];
}

interface ConditionPlan<Turn> {
	readonly condition: Condition;
	readonly jobs: Map<Turn, Writable<TurnJob<Turn>>>;
}

/**
 * One chain for each case in each condition. The chains are planned once for every case of an
 * invocation, so that each turn has one job that every wave shares. Sessions on the longest chain
 * start first. The deeper session wins a tie, so that a deep conversation does not finish last.
 */
export function planChains<Case extends PlannedCase>({
	cases,
	conditions,
	voteOrder = 'first-then-parallel',
}: ChainPlan<Case>) {
	return conditions.flatMap(condition => {
		const plan: ConditionPlan<TurnOf<Case>> = {
			condition,
			jobs: new Map<TurnOf<Case>, Writable<TurnJob<TurnOf<Case>>>>(),
		};
		return cases.map(evalCase => chainOf(plan, evalCase, voteOrder));
	});
}

/**
 * The key of the stored runs of a role: the role, the marks of the generations of its first wave,
 * the runs of that wave, and `maxRuns`. An invocation that reuses these sessions thus plans the
 * same runs. A new generation has a new mark. Its plan thus has a new key.
 */
export function planKey(role: Role, marks: readonly string[], maxRuns: number) {
	return digestValue({
		role,
		marks: marks.toSorted(compareCodeUnits),
		firstWave: FIRST_WAVE,
		maxRuns,
	});
}

function chainOf<Case extends PlannedCase>(
	plan: ConditionPlan<TurnOf<Case>>,
	evalCase: Case,
	voteOrder: Scheduling['votes'],
) {
	let judged = 0;
	for (const { frontMatter } of evalCase.judges) {
		judged = Math.max(judged, voteSteps(frontMatter.votes, voteOrder));
	}

	const turn = continuedJob(plan, evalCase, judged);
	const depth = typeof turn === 'undefined' ? 1 : turn.depth + 1;
	const chain = depth + judged;

	const planned: Writable<Chain<Case>> = {
		case: evalCase,
		condition: plan.condition,
		priority: priorityOf(chain, depth),
		votePriority: priorityOf(chain, depth + 1),
		voteOrder,
	};
	if (typeof turn !== 'undefined') planned.turn = turn;
	return planned;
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
	// Reserve one rank per depth. The next chain starts above every rank of this one.
	return (chain * (chain + 1)) / 2 + depth;
}

/** Each planned job has one identity per Condition. Include every Case below each ancestor. */
export function planRecordings<T>(
	chains: readonly { readonly case: { readonly id: string }; readonly turn?: TurnJob<T> }[],
) {
	const starts = new Set<TurnJob<T>>();
	const dependents = new Map<TurnJob<T>, string[]>();
	for (const {
		turn,
		case: { id },
	} of chains) {
		if (typeof turn === 'undefined') continue;
		starts.add(turn);
		for (let job: TurnJob<T> | undefined = turn; typeof job !== 'undefined'; job = job.parent) {
			dependents.getOrInsertComputed(job, () => []).push(id);
		}
	}
	return { starts, dependents };
}
