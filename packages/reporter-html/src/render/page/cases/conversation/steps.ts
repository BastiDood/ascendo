import {
	creditOf,
	messageResult,
	triggerName,
	type FinishedRun,
	type EvaluatedGrade,
	type MessageMark,
	type RunRecord,
	type Trigger,
} from '@ascendo/reporter';

import type { TimelineMark } from './marks.ts';

/** One Attempt at one message. It has no mark once the Attempt has ended. */
export interface Stop {
	readonly attempt: number;
	readonly mark?: TimelineMark;
}

/** The same text of several Attempts. */
export interface Reason {
	readonly attempts: readonly number[];
	readonly text: string;
}

export interface CheckReading {
	readonly id: string;
	/** Empty when every Attempt passed. */
	readonly failures: readonly Reason[];
}

export interface TriggerCount {
	readonly name: string;
	readonly kind: Trigger['kind'];
	readonly fired: number;
	/** The Attempts that sent the message. */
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

/** The Attempts of one Condition at the message with `index` before the one of their Case. */
export function stepOf(runs: readonly RunRecord[], index: number) {
	const answers = answersAt(runs, index);
	const errored = answers.filter(({ mark }) => mark === 'errored');
	return {
		stops: runs.map(run => stopOf(run, index)),
		checks: checksOf(answers),
		triggers: triggersOf(answers),
		errors: grouped(
			errored.map(({ attempt, message: { session } }) => ({
				attempt,
				text: session.errors.join('\n'),
			})),
		),
	} satisfies Step;
}

function answersAt(runs: readonly RunRecord[], index: number) {
	return runs.reduce<Answer[]>((answers, run) => {
		if (run.status === 'interrupted') return answers;

		const message = run.messages[index];
		if (typeof message !== 'undefined') {
			const { mark } = messageResult(run, index);
			answers.push({ attempt: run.attempt, mark, message });
		}
		return answers;
	}, []);
}

function stopOf(run: RunRecord, index: number): Stop {
	const { attempt } = run;
	const { mark } = messageResult(run, index);
	switch (mark) {
		case 'unsent':
			return { attempt };
		case 'interrupted':
			// A stopped Attempt says nothing about its messages. One mark at the top is enough.
			return index === 0 ? { attempt, mark } : { attempt };
		case 'answered':
		case 'passed':
		case 'failed':
		case 'errored':
			return { attempt, mark };
	}
}

function checksOf(answers: readonly Answer[]) {
	const failures = new Map<string, Failure[]>();
	for (const { attempt, message } of answers) {
		for (const check of message.checks) {
			const own = failures.getOrInsertComputed(check.id, () => []);
			const credit = creditOf(check);
			if (credit !== 1) own.push({ attempt, text: reasonOf(check, credit) });
		}
	}
	return failures
		.entries()
		.map(([id, own]) => ({ id, failures: grouped(own) }) satisfies CheckReading)
		.toArray();
}

/** Judges often give the same reason in several Votes. */
function reasonOf(outcome: EvaluatedGrade, credit: number | null) {
	switch (outcome.kind) {
		case 'assertion':
		case 'metric':
			return outcome.rationale;
		case 'judge': {
			const decision = credit === null ? null : false;
			const failed = outcome.votes.filter(({ value }) => value === decision);
			return [...new Set(failed.map(({ rationale }) => rationale))].join('\n');
		}
	}
}

function triggersOf(answers: readonly Answer[]) {
	const { length: runs } = answers;
	const triggers = new Map<string, { kind: Trigger['kind']; attempts: Set<number> }>();
	for (const { attempt, message } of answers) {
		for (const trigger of message.triggers) {
			const { attempts } = triggers.getOrInsertComputed(triggerName(trigger), () => ({
				kind: trigger.kind,
				attempts: new Set<number>(),
			}));
			attempts.add(attempt);
		}
	}
	return triggers
		.entries()
		.map(
			([name, { kind, attempts }]) =>
				({ name, kind, fired: attempts.size, runs }) satisfies TriggerCount,
		)
		.toArray();
}

function grouped(failures: readonly Failure[]) {
	return Map.groupBy(failures, ({ text }) => text)
		.entries()
		.map(
			([text, own]) =>
				({ text, attempts: own.map(({ attempt }) => attempt) }) satisfies Reason,
		)
		.toArray();
}

interface Answer {
	readonly attempt: number;
	readonly mark: MessageMark;
	readonly message: FinishedRun['messages'][number];
}

interface Failure {
	readonly attempt: number;
	readonly text: string;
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

const WORST_FIRST = ['failed', 'errored', 'passed', 'answered', 'interrupted'] as const;
