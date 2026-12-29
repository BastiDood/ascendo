import type { Report, RunRecord } from './schema.ts';
import type { RoleVerdict } from './summaries.ts';

/** Why a report has no Verdict. Only an Errored Run takes it away. */
export function missingVerdictText({ runs }: Pick<Report, 'runs'>) {
	const errors = erroredRuns(runs);
	if (typeof errors !== 'undefined') return erroredText(errors);
}

/** Why a report with Errored Runs has no Verdict and how to get one. */
export function erroredText({ errored, total }: ErroredRuns) {
	return `${errored} of ${total} runs hit an error. Ascendo needs every run before it can give a verdict. Fix the error and run the same command again without \`--refresh\` to pick up from where it left off.`;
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
export type VerdictProgress = 'decided' | 'stopped' | 'lite' | 'full' | 'cases';

/** How far a Role got against the Baseline. Every reporter derives its advice from it. */
export function progressOf(
	{ mode, attemptLimit, settings: { maxRuns } }: VerdictLimits,
	{
		verdict,
		attempts,
		interrupted,
		insufficientCases,
	}: Pick<RoleVerdict, 'verdict' | 'attempts' | 'test' | 'interrupted' | 'insufficientCases'>,
): VerdictProgress {
	if (verdict !== 'INCONCLUSIVE') return 'decided';
	if (interrupted || attempts < attemptLimit) return 'stopped';

	// A `full` run adds nothing when both Modes have the same limit.
	if (mode === 'lite' && attemptLimit < maxRuns) return 'lite';
	return insufficientCases ? 'cases' : 'full';
}
