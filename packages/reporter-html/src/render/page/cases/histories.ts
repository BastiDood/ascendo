import { CONDITIONS, type Condition, type Report, type ReportedRecording } from '@ascendo/reporter';

/** A Turn before a Case with the Recording that the Case continues in each Condition. */
export interface HistoryStep {
	readonly turn: string;
	readonly recordings: Readonly<Partial<Record<Condition, ReportedRecording>>>;
}

export interface CaseHistory {
	/** From the first Turn to the one that the Case continues. */
	readonly steps: readonly HistoryStep[];
	/** The Conditions in which a failed check kept the Case from running. */
	readonly skipped: ReadonlySet<Condition>;
}

type HistoryReport = Pick<Report, 'cases' | 'turns' | 'recordings' | 'runs'>;

/** The Recording that each Case continues in one Condition by Case ID. */
interface Starts {
	readonly condition: Condition;
	readonly last: Map<string, string>;
	/** The Cases that a failed check of their last Recording skipped. */
	readonly skipped: Set<string>;
}

/** What led to each Case that continues a Turn. The Recordings are the ones that its own Runs saw. */
export function historiesOf({ cases, turns, recordings, runs }: HistoryReport) {
	const starts = CONDITIONS.map((condition): Starts => ({
		condition,
		last: new Map<string, string>(),
		skipped: new Set<string>(),
	}));
	for (const { condition, last, skipped } of starts) {
		// Every Run of a Case in one Condition continues the same Recording.
		for (const run of runs) {
			if (run.condition !== condition || run.status === 'interrupted') continue;
			if (typeof run.continues !== 'undefined') last.set(run.case, run.continues);
		}

		for (const recording of recordings) {
			if (recording.condition !== condition) continue;
			for (const id of recording.blocked) {
				last.set(id, recording.id);
				skipped.add(id);
			}
		}
	}

	const parents = new Map(turns.map(({ id, after }) => [id, after]));
	const byId = new Map(recordings.map(recording => [recording.id, recording]));
	const histories = new Map<string, CaseHistory>();
	for (const { id, after } of cases) {
		if (typeof after === 'undefined') continue;

		const steps = new Map<string, Partial<Record<Condition, ReportedRecording>>>();
		let turn: string | undefined = after;
		while (typeof turn !== 'undefined') {
			steps.set(turn, {});
			turn = parents.get(turn);
		}

		const skipped = new Set<Condition>();
		for (const { condition, last, skipped: cases } of starts) {
			if (cases.has(id)) skipped.add(condition);

			let next = last.get(id);
			while (typeof next !== 'undefined') {
				const recording = byId.get(next);
				if (typeof recording === 'undefined') break;

				const step = steps.get(recording.turn);
				if (typeof step !== 'undefined') step[condition] = recording;
				next = recording.continues;
			}
		}

		histories.set(id, {
			steps: steps
				.entries()
				.map(([turn, recordings]) => ({ turn, recordings }))
				.toArray()
				.reverse(),
			skipped,
		});
	}
	return histories;
}
