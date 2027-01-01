import { formatScore } from '@ascendo/format';
import {
	creditOf,
	conditionLabel,
	isReused,
	lastMessage,
	prerequisiteText,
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
			if (run.reason !== 'prerequisite') {
				return run.reason === 'vote-error'
					? paint('red', 'Vote Error')
					: paint('yellow', 'Interrupted');
			}

			return `${paint('yellow', 'Unscored')} ${prerequisiteText(run.prerequisite)}`;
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
	let unavailable = 0;
	if (run.status !== 'blocked') {
		for (const grade of graders) if (creditOf(grade) === null) ++unavailable;
	}

	let result = verdict;
	if (unavailable > 0) result += paint('dim', `, ${unavailable} Unavailable`);
	if (isReused(run)) result += paint('dim', `, Reused ${reuseText(graders)}`);
	if (stale) result += paint('yellow', ', Version Mismatch');
	return result;
}

/** Only a reused session has reused grades. */
function reuseText(graders: FinishedRun['graders']) {
	let count = 0;
	for (const { reused } of graders) if (reused) ++count;

	if (count === 0) return 'Session';
	return count === graders.length
		? 'Session and Grades'
		: `Session and ${count} of ${graders.length} Grades`;
}

function scoredVerdict({ score, scoreUpper, graders }: FinishedRun, paint: Paint) {
	const rate = formatScore(score, scoreUpper);

	if (score === 1) return `${paint('green', 'Passed')} ${rate}`;

	const failed = graders.some(grade => {
		const credit = creditOf(grade);
		return credit !== null && credit < 1;
	});
	const label = failed ? paint('red', 'Failed') : 'Scored';
	return `${label} ${rate}`;
}
