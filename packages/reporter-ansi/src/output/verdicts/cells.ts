import { formatChange, formatRate } from '@ascendo/format';
import type { RoleVerdict, Verdict } from '@ascendo/reporter';

import { changeCell, rateText } from '#output/cells.ts';
import type { Cell, Paint } from '#output/table.ts';

/** A title, then the thresholds that decide the verdicts below it. */
export function titleLine(title: string, paint: Paint, verdict?: RoleVerdict) {
	const bold = paint('bold', title);
	return typeof verdict === 'undefined'
		? bold
		: `${bold}${paint('dim', ['', ...thresholdsOf(verdict)].join(' · '))}`;
}

/** A Pin comparison needs a positive lower bound for an IMPROVED Verdict. */
function thresholdsOf({ test, margin }: RoleVerdict) {
	const floor = `Floor ${formatChange(-margin)}`;

	switch (test) {
		case 'non-inferiority':
		case 'superiority':
			return [floor];
		case 'non-regression':
			return [floor, `IMPROVED when Low > ${formatChange(0)}`];
	}
}

/** The means of both sides and the interval around the estimate. The cells are blank when no Case counts. */
export function measuredCells({ measured }: Pick<RoleVerdict, 'measured'>): Cell[] {
	if (typeof measured === 'undefined') return Array.from({ length: 5 }, () => ({ text: '' }));

	const {
		referenceMean,
		subjectMean,
		estimate,
		interval: { lower, upper },
	} = measured;
	return [
		reference(referenceMean),
		{ text: formatRate(subjectMean) },
		{ text: formatChange(lower) },
		changeCell(estimate),
		{ text: formatChange(upper) },
	];
}

/** The reference side of a comparison recedes, so that the subject and the change stand out. */
export function reference(rate: number | undefined) {
	return { text: rateText(rate), format: 'dim' } satisfies Cell;
}

export function verdictCell(verdict: Verdict) {
	return { text: verdict, format: verdictFormat(verdict) } satisfies Cell;
}

function verdictFormat(verdict: Verdict) {
	switch (verdict) {
		case 'IMPROVED':
		case 'SUSTAINED':
			return ['green', 'bold'] as const;
		case 'REGRESSED':
			return ['red', 'bold'] as const;
		case 'INCONCLUSIVE':
			return ['yellow', 'bold'] as const;
	}
}

export function excludedNote(excluded: readonly string[]) {
	return excluded.length === 0 ? '' : `Excluded ${excluded.map(id => `\`${id}\``).join(', ')}`;
}
