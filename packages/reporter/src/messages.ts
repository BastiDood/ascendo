import type { GuardedType, NonEmptyTuple } from 'type-fest';

import type { Role } from './role.ts';
import {
	creditOf,
	type AnsweredMessage,
	type FinishedRun,
	type RunRecord,
	type InterruptedRun,
} from './schema.ts';
import { knownTotal } from './totals.ts';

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

interface Group {
	readonly condition: RunRecord['condition'];
	readonly case: string;
	readonly graders: readonly string[];
	readonly status: 'blocked' | 'interrupted';
	readonly cases: Map<string, PrerequisiteRun[]>;
	runs: number;
}

export interface PrerequisiteGroup extends Readonly<Omit<Group, 'cases'>> {
	readonly cases: ReadonlyMap<string, readonly PrerequisiteRun[]>;
}
/** Group by the complete set of causes so a Run counts once even when several checks failed. */
export function prerequisiteGroups(runs: Iterable<RunRecord>) {
	const groups = new Map<string, Group>();
	const sessions = new Map<string, Group>();
	for (const run of runs) {
		if (!isPrerequisiteRun(run)) continue;

		const { condition, status } = run;
		const origin = status === 'interrupted' ? run.prerequisite : lastMessage(run);
		let group = sessions.get(origin.id);
		if (typeof group === 'undefined') {
			const graders: string[] = [];
			for (const grade of origin.checks) {
				const { id } = grade;
				const value = creditOf(grade);
				if (status === 'blocked' ? value !== null && value < 1 : value === null) {
					graders.push(id);
				}
			}
			graders.sort();
			const key = JSON.stringify([condition, status, origin.case, graders]);
			group = groups.getOrInsertComputed(key, () => ({
				condition,
				status,
				case: origin.case,
				graders,
				cases: new Map<string, PrerequisiteRun[]>(),
				runs: 0,
			}));
			sessions.set(origin.id, group);
		}

		group.cases.getOrInsertComputed(run.case, () => []).push(run);
		++group.runs;
	}

	const result: ReadonlyMap<string, PrerequisiteGroup> = groups;
	return result.values();
}

export type PrerequisiteRun = GuardedType<typeof isPrerequisiteRun>;
/** A dependent Run ended at a prerequisite that failed or lacked Evidence. */
export function isPrerequisiteRun(run: RunRecord) {
	return run.status === 'blocked' || ('reason' in run && run.reason === 'prerequisite');
}

/** The message whose Session ended the Run. */
export function lastMessage<Message>({ messages }: { readonly messages: NonEmptyTuple<Message> }) {
	return messages.at(-1) ?? messages[0];
}
