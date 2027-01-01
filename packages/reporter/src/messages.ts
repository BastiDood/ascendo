import type { NonEmptyTuple } from 'type-fest';

import type { Role } from './role.ts';
import {
	creditOf,
	type AnsweredMessage,
	type FinishedRun,
	type RunRecord,
	type InterruptedRun,
} from './schema.ts';
import { knownTotal } from './totals.ts';

/** The message whose Session ended the Run. */
export function lastMessage<Message>({
	messages: [first, ...rest],
}: {
	readonly messages: NonEmptyTuple<Message>;
}) {
	return rest.at(-1) ?? first;
}

/** The answer to the message of the Case itself. Absent when the Run ended before it. */
export function ownMessage({ case: id, messages }: Pick<FinishedRun, 'case' | 'messages'>) {
	return messages.find(message => message.case === id);
}

/** Another Invocation ran every Session of the Run. */
export function isReused({
	messages,
}: {
	readonly messages: readonly Pick<AnsweredMessage, 'reused'>[];
}) {
	return messages.every(({ reused }) => reused);
}

/** The sum over the Sessions of a Run. Absent when one of them did not report the value. */
export function sessionTotal(
	{ messages }: { readonly messages: readonly Pick<AnsweredMessage, 'session'>[] },
	field: 'costUsd' | 'durationMs' | 'turns',
) {
	return knownTotal(messages.values().map(({ session }) => session[field]));
}

/** How an Attempt fared at a message before the one of its Case. */
export type MessageMark = (typeof MESSAGE_MARKS)[number];

/** The marks in the order of the legend. */
export const MESSAGE_MARKS = [
	'answered',
	'passed',
	'failed',
	'unavailable',
	'errored',
	'unsent',
	'interrupted',
] as const;

export interface MessageResult {
	readonly mark: MessageMark;
	readonly checks: AnsweredMessage['checks'];
}

/** The result of a Run at an earlier message. The root Case has the index 0. */
export function messageResult(run: RunRecord, index: number): MessageResult {
	if (run.status === 'interrupted') {
		if (run.reason !== 'prerequisite') return { mark: 'interrupted', checks: [] };

		const { prerequisite } = run;
		if (index === prerequisite.index) {
			return { mark: 'unavailable', checks: prerequisite.checks };
		}

		const mark = index < prerequisite.index ? 'answered' : 'unsent';
		return { mark, checks: [] };
	}

	const { messages } = run;
	const checks = messages[index]?.checks;
	if (typeof checks === 'undefined') return { mark: 'unsent', checks: [] };

	// A Run ends at an earlier message only when a Grader blocks it or its Session errors.
	return index === messages.length - 1
		? { mark: run.status === 'blocked' ? 'failed' : 'errored', checks }
		: { mark: checks.length === 0 ? 'answered' : 'passed', checks };
}

/**
 * Whether the summaries count a Run. An errored Session can have stopped before its Triggers and its
 * Graders. It tells nothing about the Case. A Blocked Target failed. A Blocked Canary never received its
 * message. It tells nothing about what the Plugin did to the Case.
 */
export function isCounted(status: FinishedRun['status'], role: Role) {
	switch (status) {
		case 'completed':
			return true;
		case 'blocked':
			return role === 'target';
		case 'errored':
			return false;
	}
}

export function prerequisiteText({
	case: owner,
	checks,
}: NonNullable<InterruptedRun['prerequisite']>) {
	let names = '';
	for (const grade of checks) {
		if (creditOf(grade) !== null) continue;

		const { id } = grade;

		if (names.length > 0) names += ', ';
		names += `\`${id}\``;
	}
	return `after \`${owner}\`: Unavailable ${names}`;
}

/**
 * The checks of a Run that lacked their Evidence. A blocked Run lacks none. Its Graders never saw a
 * reply.
 */
export function unavailableChecks(run: RunRecord) {
	switch (run.status) {
		case 'interrupted':
		case 'blocked':
			return [];
		case 'completed':
		case 'errored':
			return run.graders.filter(grade => creditOf(grade) === null);
	}
}
