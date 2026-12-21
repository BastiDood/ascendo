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
	readonly judges?: readonly PlannedJudge[];
}

interface PlannedJudge {
	readonly frontMatter: { readonly votes: number };
}
export interface PlannedCase {
	readonly judges: readonly PlannedJudge[];
	readonly continues?: PlannedTurn;
}

export type TurnOf<Case extends PlannedCase> = NonNullable<Case['continues']>;

export interface ChainPlan<Case> {
	readonly cases: readonly Case[];
	readonly preflight?: boolean;
	readonly runs?: Scheduling['runs'];
	readonly voteOrder?: Scheduling['votes'];
	readonly conditions: readonly Condition[];
}

export interface TurnJob<Turn> {
	readonly turn: Turn;
	readonly condition: Condition;
	readonly parent?: TurnJob<Turn>;
	/** Preflight counts preceding Sessions to break ties. Waves rank only remaining work. */
	readonly before: number | null;
	readonly judgeSteps: number;
	readonly downstream: number;
	readonly priority: number;
}

/** What every attempt of one case in one condition shares: its turn and its priorities. */
export interface Chain<Case extends PlannedCase> {
	readonly case: Case;
	readonly condition: Condition;
	readonly turn?: TurnJob<TurnOf<Case>>;
	readonly judgeSteps: number;
	readonly voteOrder: Scheduling['votes'];
}

interface ConditionPlan<Turn> {
	readonly preflight: boolean;
	readonly voteOrder: Scheduling['votes'];
	readonly condition: Condition;
	readonly jobs: Map<Turn, Writable<TurnJob<Turn>>>;
}

/** Share each Turn per Condition. Propagate the longest remaining path from each Case to its root. */
export function planChains<Case extends PlannedCase>({
	cases,
	conditions,
	voteOrder = 'first-then-parallel',
	runs = 'sequential',
	preflight = false,
}: ChainPlan<Case>) {
	const attempts = runs === 'sequential' ? FIRST_WAVE : 1;
	return conditions.flatMap(condition => {
		const plan = {
			condition,
			preflight,
			voteOrder,
			jobs: new Map<TurnOf<Case>, Writable<TurnJob<TurnOf<Case>>>>(),
		};
		return cases.map((subject): Chain<Case> => {
			const judgeSteps = longestJudge(subject.judges, voteOrder);
			const chain: Writable<Chain<Case>> = {
				case: subject,
				condition,
				judgeSteps,
				voteOrder,
			};

			if (typeof subject.continues === 'undefined') return chain;

			const start = jobOf(plan, subject.continues);
			chain.turn = start;
			rankPath(start, preflight ? 0 : attempts + judgeSteps);
			return chain;
		});
	});
}

/** One job per turn and condition, however many cases continue the turn. */
function jobOf<Turn extends PlannedTurn>(
	plan: ConditionPlan<Turn>,
	turn: Turn,
): Writable<TurnJob<Turn>> {
	const known = plan.jobs.get(turn);
	if (typeof known !== 'undefined') return known;

	const job: Writable<TurnJob<Turn>> = {
		turn,
		condition: plan.condition,
		before: plan.preflight ? 0 : null,
		judgeSteps: longestJudge(turn.judges ?? [], plan.voteOrder),
		priority: 0,
		downstream: 0,
	};
	const { parent } = turn;
	if (typeof parent !== 'undefined') {
		const parentJob = jobOf(plan, parent);
		job.parent = parentJob;
		if (parentJob.before !== null) job.before = parentJob.before + 1 + parentJob.judgeSteps;
	}
	plan.jobs.set(turn, job);
	return job;
}

function longestJudge(judges: PlannedCase['judges'], order: Scheduling['votes']) {
	let steps = 0;
	for (const { frontMatter } of judges) {
		steps = Math.max(steps, voteSteps(frontMatter.votes, order));
	}
	return steps;
}

/** A shorter continuation cannot increase any shared ancestor's priority. */
function rankPath<T>(start: TurnJob<T>, continuation: number) {
	let remaining = continuation;
	let job: Writable<TurnJob<T>> | undefined = start;
	while (typeof job !== 'undefined') {
		if (job.priority > 0 && job.downstream >= remaining) return;
		job.downstream = remaining;
		remaining += 1 + job.judgeSteps;
		job.priority = sessionPriority({ before: job.before, remaining });
		job = job.parent;
	}
}

/** A Vote on a shorter parallel Judge path cannot inherit another Judge's dependency steps. */
export function votePriority(
	job: Pick<TurnJob<unknown>, 'before' | 'downstream'>,
	{ steps, remaining = steps }: { steps: number; remaining?: number },
) {
	const before = job.before === null ? null : job.before + 1 + steps - remaining;
	return sessionPriority({ before, remaining: job.downstream + remaining });
}

/** Each full path length has a separate range of ranks. Later Sessions win within that range. */
function sessionPriority({ before, remaining }: { before: number | null; remaining: number }) {
	if (before === null) return remaining;

	const length = before + remaining;
	return (length * (length - 1)) / 2 + before + 1;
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
