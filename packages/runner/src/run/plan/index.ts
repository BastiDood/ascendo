import { compareCodeUnits } from '@ascendo/adapter/order';
import type { Scheduling } from '@ascendo/core/harness';
import type { Writable } from 'type-fest';

import type { Condition } from '#run/condition.ts';
import { digestValue } from '#run/digest/index.ts';
import type { Role } from '#run/role.ts';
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

export interface AttemptJob<Case extends PlannedCase> extends Chain<Case> {
	readonly attempt: number;
}

/** The attempt numbers of one wave, both included. */
export interface Attempts {
	readonly first: number;
	readonly last: number;
}

interface ConditionPlan<Turn> {
	readonly condition: Condition;
	readonly jobs: Map<Turn, Writable<TurnJob<Turn>>>;
}

// The chain length decides; the depth only breaks ties. The depth must thus stay below this weight.
const CHAIN = 1000;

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

/** The attempts of one wave of each chain, chain by chain. */
export function attemptsOf<Case extends PlannedCase>(
	chains: readonly Chain<Case>[],
	{ first, last }: Attempts,
) {
	return chains.flatMap(chain =>
		Array.from(
			{ length: last - first + 1 },
			(_, index) => ({ ...chain, attempt: first + index }) satisfies AttemptJob<Case>,
		),
	);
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
	const waitForFirst =
		voteOrder === 'first-then-parallel' &&
		evalCase.judges.some(({ frontMatter }) => frontMatter.votes > 1);
	let judged = evalCase.judges.length > 0 ? 1 : 0;
	if (waitForFirst) judged = 2;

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
	return chain * CHAIN + depth;
}
