import {
	messageResult,
	triggerName,
	type FinishedRun,
	type GraderOutcome,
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

interface Answer {
	readonly attempt: number;
	readonly mark: MessageMark;
	readonly message: FinishedRun['messages'][number];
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

function checksOf(answers: readonly Answer[]) {
	const failures = new Map<string, Failure[]>();
	for (const { attempt, message } of answers) {
		for (const check of message.checks) {
			const own = failures.getOrInsertComputed(check.id, () => []);
			if (check.score < 1) own.push({ attempt, text: reasonOf(check) });
		}
	}
	return failures
		.entries()
		.map(([id, own]) => ({ id, failures: grouped(own) }) satisfies CheckReading)
		.toArray();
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

interface Failure {
	readonly attempt: number;
	readonly text: string;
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

/** Judges often give the same reason in several Votes. */
function reasonOf(outcome: GraderOutcome) {
	switch (outcome.kind) {
		case 'check':
			return outcome.rationale ?? '';
		case 'judge': {
			const failed = outcome.votes.filter(({ verdict }) => verdict === 'FAIL');
			return [...new Set(failed.map(({ rationale }) => rationale))].join('\n');
		}
	}
}

/** Whether the Attempt sent the message with `index`. */
export function hasSent(run: RunRecord, index: number) {
	return run.status !== 'interrupted' && run.messages.length > index;
}

/** The final square summarizes the Case itself. Earlier checks can pass even when the Case fails. */
export function caseMark(runs: readonly RunRecord[]) {
	return worstOf(runs.map(run => caseStop(run)));
}

function caseStop(run: RunRecord): Stop {
	const { attempt } = run;

	switch (run.status) {
		case 'completed':
			return { attempt, mark: run.passed ? 'passed' : 'failed' };
		case 'blocked':
			return { attempt, mark: 'failed' };
		case 'errored':
		case 'interrupted':
			return { attempt, mark: run.status };
	}
}

/** The mark that stands for all Attempts at a message. A failure hides every other one. */
export function worstOf(stops: readonly Stop[]) {
	const marks = new Set(stops.map(({ mark }) => mark));
	return WORST_FIRST.find(mark => marks.has(mark));
}

const WORST_FIRST = ['failed', 'errored', 'passed', 'answered', 'interrupted'] as const;
