import {
	creditOf,
	messageResult,
	triggerName,
	type InterruptedRun,
	type FinishedRun,
	type EvaluatedGrade,
	type JudgeGrade,
	type RunRecord,
	type Trigger,
} from '@ascendo/reporter';

import type { TimelineMark } from './marks.ts';

/** One Attempt at one message. It has no mark once the Attempt has ended. */
export interface Stop {
	readonly attempt: number;
	readonly mark?: TimelineMark;
}

type Explanation = string | NonNullable<InterruptedRun['prerequisite']> | JudgeGrade;

/** Attempts can share a rationale. A Judge can also have distinct Votes. */
export interface Reason {
	readonly attempts: readonly number[];
	readonly text: Explanation;
}

export interface CheckReading {
	readonly id: string;
	readonly failures: readonly Reason[];
	readonly unavailable: readonly Reason[];
}

export interface TriggerCount {
	readonly name: string;
	readonly kind: Trigger['kind'];
	readonly fired: number;
	/** The Attempts with recorded Triggers at this message. */
	readonly runs: number;
}

/** What all Attempts of one Condition did at one earlier message. */
export interface Step {
	/** In the order of the Runs. */
	readonly stops: readonly Stop[];
	readonly checks: readonly CheckReading[];
	readonly triggers: readonly TriggerCount[];
	readonly errors: readonly Reason[];
}

type AttemptsByReason = Map<Explanation, number[]>;

/** The Attempts of one Condition at the message with `index` before the one of their Case. */
export function stepOf(runs: readonly RunRecord[], index: number) {
	const stops: Stop[] = [];
	const checks = new Map<string, { failures: AttemptsByReason; unavailable: AttemptsByReason }>();
	const triggers = new Map<string, { kind: Trigger['kind']; attempts: Set<number> }>();
	const errors = new Map<string, number[]>();
	let observed = 0;
	for (const run of runs) {
		const { attempt } = run;
		const { mark, checks: grades } = messageResult(run, index);
		switch (mark) {
			case 'unsent':
				stops.push({ attempt });
				continue;
			case 'interrupted':
				stops.push(index === 0 ? { attempt, mark } : { attempt });
				continue;
			case 'passed':
			case 'answered':
			case 'errored':
			case 'unavailable':
			case 'failed':
				break;
		}
		stops.push({ attempt, mark });
		for (const grade of grades) {
			const { unavailable, failures } = checks.getOrInsertComputed(grade.id, () => ({
				failures: new Map<Explanation, number[]>(),
				unavailable: new Map<Explanation, number[]>(),
			}));

			const credit = creditOf(grade);
			if (credit === 1) continue;

			const reasons = credit === null ? unavailable : failures;
			const explanation =
				run.status === 'interrupted' && run.reason === 'prerequisite'
					? run.prerequisite
					: reasonOf(grade, credit);
			reasons.getOrInsertComputed(explanation, () => []).push(attempt);
		}

		if (run.status === 'interrupted') continue;

		const message = run.messages[index];
		if (typeof message === 'undefined') continue;
		++observed;
		if (mark === 'errored') {
			errors.getOrInsertComputed(message.session.errors.join('\n'), () => []).push(attempt);
		}
		for (const trigger of message.triggers) {
			const { attempts } = triggers.getOrInsertComputed(triggerName(trigger), () => ({
				kind: trigger.kind,
				attempts: new Set<number>(),
			}));
			attempts.add(attempt);
		}
	}
	return {
		stops,
		checks: checks
			.entries()
			.map(([id, { failures, unavailable }]) => ({
				id,
				failures: grouped(failures),
				unavailable: grouped(unavailable),
			}))
			.toArray(),
		triggers: triggers
			.entries()
			.map(([name, { kind, attempts }]) => ({
				name,
				kind,
				fired: attempts.size,
				runs: observed,
			}))
			.toArray(),
		errors: grouped(errors),
	} satisfies Step;
}

function grouped(reasons: ReadonlyMap<Explanation, number[]>) {
	return reasons
		.entries()
		.map(([text, attempts]) => ({ text, attempts }))
		.toArray();
}

/** A shared rationale needs only the Grader status. Distinct Votes keep their own labels. */
function reasonOf(outcome: EvaluatedGrade, credit: number | null) {
	if (outcome.kind !== 'judge') return outcome.rationale;

	let reason: string | undefined;
	const decision = credit === null ? null : false;
	for (const { value, rationale } of outcome.votes) {
		if (value === true) continue;
		if (value !== decision || (typeof reason !== 'undefined' && reason !== rationale)) {
			return outcome;
		}
		reason = rationale;
	}
	return reason ?? '';
}

export type CaseCells = ReturnType<typeof caseCells>;
/** Keep each Attempt in its column. Only a visible final cell can represent the Case. */
export function caseCells(runs: readonly RunRecord[], index: number) {
	let lowest: FinishedRun | undefined;
	let errored: FinishedRun | undefined;
	const cells = runs.map(run => sentAt(run, index));
	for (const run of cells) {
		if (typeof run === 'undefined') continue;
		if (run.status === 'errored') errored ??= run;
		else if (typeof lowest === 'undefined' || run.score < lowest.score) lowest = run;
	}

	const preview =
		typeof lowest === 'undefined' || lowest.score === 1 ? (errored ?? lowest) : lowest;
	return { cells, preview };
}

/** A Run has a cell only at messages it sent. */
export function sentAt(run: RunRecord, index: number) {
	if (run.status !== 'interrupted' && run.messages.length > index) return run;
}

/** The mark that stands for all Attempts at a message. A failure hides every other one. */
export function worstOf(stops: readonly Stop[]) {
	const marks = new Set(stops.map(({ mark }) => mark));
	return WORST_FIRST.find(mark => marks.has(mark));
}

const WORST_FIRST = [
	'failed',
	'errored',
	'unavailable',
	'passed',
	'answered',
	'interrupted',
] as const;
