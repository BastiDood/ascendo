import type { InterruptedRun, Report, RunRecord } from './schema.ts';
import type { RoleVerdict } from './summaries.ts';

/** Why a report has no Verdict. An agent Session or a Vote can fail. */
export function missingVerdictText({ runs }: Pick<Report, 'runs'>) {
	const errors = erroredRuns(runs);
	if (typeof errors !== 'undefined') return erroredText(errors);
}

/** Why a report with Errored Runs has no Verdict and how to get one. */
export function erroredText({ errored, total, voteError }: ErroredRuns) {
	return typeof voteError === 'undefined'
		? `${errored} of ${total} runs hit an error. Ascendo needs every run before it can give a verdict. Fix the error and run the same command again without \`--refresh\` to pick up from where it left off.`
		: `${errored} of ${total} runs hit an error. A Judge returned no valid Vote. ${voteError} Run the same command again without \`--refresh\` to reuse completed work.`;
}

/** Runs without a result due to an agent Session error or an exhausted Vote. */
export interface ErroredRuns {
	readonly errored: number;
	readonly voteError?: string;
	/** Every Run of the report. */
	readonly total: number;
}

export interface RunStatus extends Pick<RunRecord, 'status'>, Pick<InterruptedRun, 'voteError'> {}

/** Absent when no Run lost its result to an error. */
export function erroredRuns(runs: Iterable<RunStatus>) {
	let errored = 0;
	let total = 0;
	let voteError: string | undefined;
	for (const run of runs) {
		++total;
		if (typeof run.voteError === 'undefined') {
			if (run.status === 'errored') ++errored;
			continue;
		}
		++errored;
		voteError ??= run.voteError;
	}

	if (errored === 0) return;
	return typeof voteError === 'undefined' ? { errored, total } : { errored, total, voteError };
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
