import { formatRate } from '@ascendo/format';
import { conditionLabel, type FinishedRun, type Progress, type RunRecord } from '@ascendo/reporter';

import type { Paint } from './output.ts';

/** One line per finished run; the details wait for the report, where no other run interleaves. */
export function progressLine(run: RunRecord, { finished, total, harness }: Progress, paint: Paint) {
	const { length: digits } = String(total);
	const counter = paint('dim', `[${String(finished).padStart(digits)}/${total}]`);
	return `${counter} \`${harness}\` \`${run.case}\` ${conditionLabel(run.condition)} #${run.attempt}: ${progressVerdict(run, paint)}`;
}

function progressVerdict(run: RunRecord, paint: Paint) {
	switch (run.status) {
		case 'interrupted':
			return paint('yellow', 'Interrupted');
		case 'errored':
			return withOrigin(run, paint('red', 'Errored'), paint);
		case 'completed':
			return withOrigin(run, scoredVerdict(run, paint), paint);
	}
}

/** What the run reuses and whether it has a Version Mismatch. The text follows the verdict of the run. */
function withOrigin(
	{ reused, stale, graders }: Pick<FinishedRun, 'reused' | 'stale' | 'graders'>,
	verdict: string,
	paint: Paint,
) {
	const { length: unavailable } = graders.filter(
		outcome => outcome.kind === 'check' && outcome.value === null,
	);
	let result = verdict;
	if (unavailable > 0) result += paint('dim', `, ${unavailable} Unavailable`);
	if (reused) result += paint('dim', `, Reused ${reuseText(graders)}`);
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
