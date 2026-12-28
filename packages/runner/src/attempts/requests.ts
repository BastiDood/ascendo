import { ROLES, type Role } from '@ascendo/reporter';
import type { NonEmptyTuple, Writable } from 'type-fest';

import type { Chosen } from './decide.ts';
import type { Attempt } from './link.ts';

/** A message with the Case that owns it. */
interface RequestedMessage {
	readonly case: { readonly id: string; readonly role: Role };
	/** This Invocation evaluates the Case. */
	readonly isSelected: boolean;
}

/** The Cases of one Role with the number of Attempts that the caller wants of them. */
export interface Request {
	/** The indexes of the messages of every selected Case of the Role. One Attempt must serve all of them. */
	readonly cases: Readonly<NonEmptyTuple<number>>;
	/** The most that one of them needs. */
	readonly attempts: number;
	/** What each Case needs by the index of its message. A Case that needs nothing is absent. */
	readonly runs: ReadonlyMap<number, number>;
}

/**
 * Splits the wanted Runs of a conversation by Role. `runs` gives them by the ID of the Case. A Verdict
 * reads one Role. An Attempt that lacks one of its Cases would change what the Verdict describes.
 */
export function requestsFor(
	messages: Iterable<RequestedMessage>,
	runs: ReadonlyMap<string, number>,
) {
	const requests: Request[] = [];
	const byRole = Map.groupBy(
		Iterator.from(messages)
			.map(({ case: { id, role }, isSelected }, index) => ({ id, role, isSelected, index }))
			.filter(({ isSelected }) => isSelected),
		({ role }) => role,
	);
	for (const role of ROLES) {
		const selected = byRole.get(role);
		if (typeof selected === 'undefined') continue;

		const [first, ...others] = selected;
		if (typeof first === 'undefined') continue;

		let attempts = 0;
		const own = new Map<number, number>();
		for (const { id, index } of selected) {
			const count = runs.get(id) ?? 0;
			if (count > 0) own.set(index, count);
			attempts = Math.max(attempts, count);
		}

		if (attempts > 0) {
			requests.push({
				cases: [first.index, ...others.map(({ index }) => index)],
				attempts,
				runs: own,
			});
		}
	}
	return requests;
}

/** One Run that a request wants. */
export interface WantedRun<Reply> {
	/** The index of the message of its Case. */
	readonly index: number;
	/** Its place among the Attempts of the request from 1 on. */
	readonly number: number;
	/** Absent when the request needs a new Attempt. */
	readonly attempt?: Attempt<Reply>;
	/** The place of that new Attempt among the new ones. The Roles share each of them. */
	readonly fresh: number;
}

/** The Runs that the requests want. Each Case reads the first Attempts that count. New ones follow. */
export function* wantedRuns<Reply>(chosen: Iterable<Chosen<Reply, Pick<Request, 'runs'>>>) {
	for (const {
		request: { runs },
		attempts,
	} of chosen) {
		for (const [index, count] of runs) {
			for (let place = 0; place < count; ++place) {
				const wanted: Writable<WantedRun<Reply>> = {
					index,
					number: place + 1,
					fresh: place - attempts.length,
				};
				const attempt = attempts[place];
				if (typeof attempt !== 'undefined') wanted.attempt = attempt;
				yield wanted satisfies WantedRun<Reply>;
			}
		}
	}
}
