import type { StepDraft, ToolDraft } from './draft.ts';

/** The end of an agent as the harness reports it. No step shows it. */
interface EndOfAgent {
	readonly type: 'end';
	readonly agentId: string;
}

/** The start or the result of a step, or the end of an agent, at its time. */
interface Entry {
	readonly step: StepDraft | EndOfAgent;
	/** Empty until a neighbor gives an entry without a time its own. */
	time: string;
	/** Orders the entries of the same time. */
	readonly arrival: number;
}

/** The steps of one agent in their own order. A tool call is there twice: at its start and at its result. */
export class Timeline {
	readonly tools = new Map<string, ToolDraft>();
	readonly #entries: Entry[] = [];

	/** An entry without a time takes the one before it. The first ones take the one after them. */
	push(entry: Entry) {
		const last = this.#entries.at(-1);

		if (entry.time === '') {
			entry.time = last?.time ?? '';
		} else if (last?.time === '') {
			for (const untimed of this.#entries) untimed.time = entry.time;
		}
		this.#entries.push(entry);
	}

	/**
	 * Puts the start of an operation at its time. The Harness reports the operation only when it ends. An
	 * entry of the same time stays behind it, so that nothing counts as known too early.
	 */
	insert(entry: Entry) {
		const last = this.#entries.findLastIndex(({ time }) => time < entry.time);
		this.#entries.splice(last + 1, 0, entry);
	}

	values() {
		return this.#entries.values();
	}
}

/** Every entry by time. The entries of one timeline keep their own order. */
export function* merged(timelines: Iterable<Timeline>) {
	const cursors: Cursor[] = [];
	for (const timeline of timelines) {
		const entries = timeline.values();
		const { value: head } = entries.next();
		if (typeof head !== 'undefined') cursors.push({ entries, head });
	}

	for (let first = earliest(cursors); typeof first !== 'undefined'; first = earliest(cursors)) {
		yield first.head;
		const { value: head } = first.entries.next();
		if (typeof head === 'undefined') cursors.splice(cursors.indexOf(first), 1);
		else first.head = head;
	}
}

interface Cursor {
	readonly entries: Iterator<Entry, undefined>;
	head: Entry;
}

function earliest(cursors: readonly Cursor[]) {
	let first: Cursor | undefined;
	for (const cursor of cursors) {
		if (typeof first === 'undefined' || precedes(cursor.head, first.head)) first = cursor;
	}
	return first;
}

function precedes({ time: a, arrival: x }: Entry, { time: b, arrival: y }: Entry) {
	return a === b ? x < y : a < b;
}
