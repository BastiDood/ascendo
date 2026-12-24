import { greatest } from 'd3-array';

/** A stored recording that a case can continue. */
interface Candidate {
	/** The sessions of the case that count below the recording. */
	readonly runs: number;
	/** This machine can start another session from the recording. */
	readonly local: boolean;
}

/**
 * The recording below which the case already has its runs. It needs no session so that any
 * machine can have recorded it. Otherwise, only a recording of this machine can take the missing
 * runs. The one with the most runs then needs the fewest. The candidates are in the order of
 * their start. The earliest one wins a tie.
 */
export function chooseRecording<Own extends Candidate>(needed: number, candidates: readonly Own[]) {
	const complete = candidates.filter(({ runs }) => runs >= needed);
	return greatest(
		complete.length > 0 ? complete : candidates.filter(({ local }) => local),
		({ runs }) => runs,
	);
}
