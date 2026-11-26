import type { Writable } from 'type-fest';

import type { Arm } from '#run/arm.ts';

export interface PlannedTurn {
	readonly parent?: this;
}

export interface PlannedTask {
	readonly judges: { readonly length: number };
	readonly continues?: PlannedTurn;
}

export type TurnOf<Task extends PlannedTask> = NonNullable<Task['continues']>;

export interface JobPlan<Task> {
	readonly tasks: readonly Task[];
	readonly runs: number;
	readonly ablation: boolean;
}

export interface TurnJob<Turn> {
	readonly turn: Turn;
	readonly arm: Arm;
	readonly parent?: TurnJob<Turn>;
	/** 1 for the first turn of a conversation. */
	readonly depth: number;
	readonly priority: number;
}

export interface AttemptJob<Task extends PlannedTask> {
	readonly task: Task;
	readonly arm: Arm;
	readonly attempt: number;
	readonly turn?: TurnJob<TurnOf<Task>>;
	readonly priority: number;
	/** A vote waits for the session of its attempt, so it sits one level deeper. */
	readonly votePriority: number;
}

interface ArmPlan<Turn> {
	readonly arm: Arm;
	readonly jobs: Map<Turn, Writable<TurnJob<Turn>>>;
}

// The chain length decides; the depth only breaks ties, so it must stay below this weight.
const CHAIN = 1000;

/**
 * Sessions on the longest chain start first, and the deeper session wins a tie, so that a deep
 * conversation does not finish last.
 */
export function planJobs<Task extends PlannedTask>({ tasks, runs, ablation }: JobPlan<Task>) {
	const arms: readonly Arm[] = ablation ? ['plugin', 'baseline'] : ['plugin'];
	return arms.flatMap(arm => {
		const plan: ArmPlan<TurnOf<Task>> = {
			arm,
			jobs: new Map<TurnOf<Task>, Writable<TurnJob<TurnOf<Task>>>>(),
		};
		return tasks.flatMap(task => attemptsOf(plan, task, runs));
	});
}

function attemptsOf<Task extends PlannedTask>(
	plan: ArmPlan<TurnOf<Task>>,
	task: Task,
	runs: number,
) {
	const judged = Number(task.judges.length > 0);
	const turn = continuedJob(plan, task, judged);
	const depth = typeof turn === 'undefined' ? 1 : turn.depth + 1;
	const chain = depth + judged;

	return Array.from({ length: runs }, (_, index) => {
		const job: Writable<AttemptJob<Task>> = {
			task,
			arm: plan.arm,
			attempt: index + 1,
			priority: priorityOf(chain, depth),
			votePriority: priorityOf(chain, depth + 1),
		};
		if (typeof turn !== 'undefined') job.turn = turn;
		return job;
	});
}

function continuedJob<Task extends PlannedTask>(
	plan: ArmPlan<TurnOf<Task>>,
	{ continues }: Task,
	judged: number,
) {
	if (typeof continues === 'undefined') return;

	const job = jobOf(plan, continues);
	raise(plan, continues, job.depth + 1 + judged);
	return job;
}

/** Every turn before a task lies on the task's chain. */
function raise<Turn extends PlannedTurn>(plan: ArmPlan<Turn>, turn: Turn, chain: number) {
	let current = turn;
	while (true) {
		const job = jobOf(plan, current);
		job.priority = Math.max(job.priority, priorityOf(chain, job.depth));

		const { parent } = current;
		if (typeof parent === 'undefined') return;
		current = parent;
	}
}

/** One job per turn and arm, however many tasks continue the turn. */
function jobOf<Turn extends PlannedTurn>(plan: ArmPlan<Turn>, turn: Turn): Writable<TurnJob<Turn>> {
	const known = plan.jobs.get(turn);
	if (typeof known !== 'undefined') return known;

	const job: Writable<TurnJob<Turn>> = { turn, arm: plan.arm, depth: 1, priority: 0 };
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
