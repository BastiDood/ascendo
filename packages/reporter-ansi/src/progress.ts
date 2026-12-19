import { formatRate } from '@ascendo/format';
import type { FinishedRun, Progress, RunRecord } from '@ascendo/reporter';

import type { Paint } from './output.ts';

/** One line per finished run; the details wait for the report, where no other run interleaves. */
export function progressLine(run: RunRecord, { finished, total, harness }: Progress, paint: Paint) {
	const { length: digits } = String(total);
	const counter = paint('dim', `[${String(finished).padStart(digits)}/${total}]`);
	return `${counter} \`${harness}\` \`${run.case}\` ${run.condition} #${run.attempt}: ${progressVerdict(run, paint)}`;
}

function progressVerdict(run: RunRecord, paint: Paint) {
	switch (run.status) {
		case 'interrupted':
			return paint('yellow', 'interrupted');
		case 'errored':
			return withOrigin(run, paint('red', 'errored'), paint);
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
	const reuse = reused ? `${verdict}${paint('dim', `, reused ${reuseText(graders)}`)}` : verdict;
	return stale ? `${reuse}${paint('yellow', ', Version Mismatch')}` : reuse;
}

/** Only a reused session has reused grades. */
function reuseText(graders: FinishedRun['graders']) {
	const reused = graders.filter(({ reused }) => reused);
	if (reused.length === 0) return 'session';
	return reused.length === graders.length
		? 'session and grades'
		: `session and ${reused.length} of ${graders.length} grades`;
}

function scoredVerdict({ passed, score }: Pick<FinishedRun, 'passed' | 'score'>, paint: Paint) {
	const outcome = passed ? paint('green', 'passed') : paint('red', 'failed');
	return `${outcome} ${formatRate(score)}`;
}
