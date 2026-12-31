import { formatRate } from '@ascendo/format';
import {
	conditionLabel,
	isReused,
	lastMessage,
	unavailableChecks,
	type FinishedRun,
	type Progress,
	type RunRecord,
} from '@ascendo/reporter';

import type { Paint } from './output/index.ts';

/** One line per Run outcome. The Session counts can change independently. */
export function progressLine(
	run: RunRecord,
	{ finished, total, harness }: Pick<Progress, 'finished' | 'total' | 'harness'>,
	paint: Paint,
) {
	const { length: digits } = String(total);
	const counter = paint('dim', `[Runs ${String(finished).padStart(digits)}/${total}]`);
	return `${counter} \`${harness}\` \`${run.case}\` ${conditionLabel(run.condition)} #${run.attempt}: ${progressVerdict(run, paint)}`;
}

function progressVerdict(run: RunRecord, paint: Paint) {
	switch (run.status) {
		case 'interrupted':
			return paint('yellow', 'Interrupted');
		case 'errored':
			return withOrigin(run, paint('red', 'Errored'), paint);
		case 'blocked': {
			const { case: owner } = lastMessage(run);
			return withOrigin(run, `${paint('red', 'Blocked')} after \`${owner}\``, paint);
		}
		case 'completed':
			return withOrigin(run, scoredVerdict(run, paint), paint);
	}
}

/** What the run reuses and whether it has a Version Mismatch. The text follows the verdict of the run. */
function withOrigin(run: FinishedRun, verdict: string, paint: Paint) {
	const { stale, graders } = run;
	const { length: unavailable } = unavailableChecks(run);
	let result = verdict;
	if (unavailable > 0) result += paint('dim', `, ${unavailable} Unavailable`);
	if (isReused(run)) result += paint('dim', `, Reused ${reuseText(graders)}`);
	if (stale) result += paint('yellow', ', Version Mismatch');
	return result;
}

/** Only a reused session has reused grades. */
function reuseText(graders: FinishedRun['graders']) {
	const reused = graders.filter(({ reused }) => reused);
	if (reused.length === 0) return 'Session';
	return reused.length === graders.length
		? 'Session and Grades'
		: `Session and ${reused.length} of ${graders.length} Grades`;
}

function scoredVerdict({ passed, score }: Pick<FinishedRun, 'passed' | 'score'>, paint: Paint) {
	const outcome = passed ? paint('green', 'Passed') : paint('red', 'Failed');
	return `${outcome} ${formatRate(score)}`;
}
