import type { Report, RunRecord } from './schema.ts';
import type { RoleVerdict } from './summaries.ts';

/** Why a report has no Verdict. Only an Errored Run takes it away. */
export function missingVerdictText({ runs }: Pick<Report, 'runs'>) {
	const errors = erroredRuns(runs);
	if (typeof errors !== 'undefined') return erroredText(errors);
}

/** Why a report with Errored Runs has no Verdict and how to get one. */
export function erroredText({ errored, total }: ErroredRuns) {
	return `${errored} of ${total} Runs ended with an error. The report has no Verdict against the Baseline or the Pin. It cannot become a Pin. Fix the cause. Then run the command again without \`--refresh\`. It reuses every valid reply.`;
}

/** The Errored Runs of a report. */
export interface ErroredRuns {
	readonly errored: number;
	/** Every Run of the report. */
	readonly total: number;
}

/** Absent when no Run errored. */
export function erroredRuns(runs: Iterable<Pick<RunRecord, 'status'>>) {
	let errored = 0;
	let total = 0;
	for (const { status } of runs) {
		++total;
		if (status === 'errored') ++errored;
	}

	if (errored > 0) return { errored, total } satisfies ErroredRuns;
}

/** What a Mode allows and what `full` would. */
export interface VerdictLimits extends Pick<Report, 'mode' | 'attemptLimit'> {
	readonly settings: Pick<Report['settings'], 'maxRuns'>;
}

/** `lite` and `full` name the limit that an open Role reached. A `stopped` one could have gone on. */
export type VerdictProgress = 'decided' | 'stopped' | 'lite' | 'full';

/** How far a Role got against the Baseline. Every reporter derives its advice from it. */
export function progressOf(
	{ mode, attemptLimit, settings: { maxRuns } }: VerdictLimits,
	{ verdict, attempts }: Pick<RoleVerdict, 'verdict' | 'attempts' | 'test'>,
): VerdictProgress {
	if (verdict !== 'INCONCLUSIVE') return 'decided';
	if (attempts < attemptLimit) return 'stopped';

	// A `full` run adds nothing when both Modes have the same limit.
	return mode === 'lite' && attemptLimit < maxRuns ? 'lite' : 'full';
}
