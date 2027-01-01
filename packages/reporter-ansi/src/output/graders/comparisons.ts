import { formatChange, formatPassRateChange } from '@ascendo/format';
import {
	comparisonReason,
	policyLabel,
	type ComparisonDecision,
	type Report,
} from '@ascendo/reporter';

import { changeCell } from '#output/cells.ts';
import { prepareTable, type Cell, type Paint } from '#output/table.ts';

export function comparisonLines(cases: Report['cases'], paint: Paint) {
	const rows: Cell[][] = [];
	for (const {
		id,
		enforcement: { comparisons },
	} of cases) {
		for (const comparison of comparisons) {
			const { grader, policy, source, limit, decision } = comparison;

			rows.push([
				{ text: `\`${id}\`` },
				{ text: `\`${grader}\`` },
				{ text: policyLabel(policy) },
				{ text: limit === null ? '' : `${limit.passes}/${limit.per}` },
				comparisonChange(comparison),
				{ text: decision },
				{ text: comparisonNote(comparison) },
				{ text: `\`${source}\`` },
			]);
		}
	}

	if (rows.length === 0) return [];

	const table = prepareTable({
		header: ['Case', 'Grader', 'Requirement', 'Limit', 'Change', 'Result', 'Reason', 'Source'],
		numeric: [false, false, false, true, true, false, false, false],
		rows,
	});
	return [paint('bold', 'Grader Comparisons'), ...table.render(paint)];
}

function comparisonChange(comparison: ComparisonDecision) {
	if (!('change' in comparison) || typeof comparison.change === 'undefined') return { text: '' };

	const { lower, upper } = comparison.change;
	return lower === upper
		? changeCell(lower, formatPassRateChange)
		: { text: `[${formatPassRateChange(lower)} to ${formatPassRateChange(upper)}]` };
}

function comparisonNote(comparison: ComparisonDecision) {
	switch (comparison.decision) {
		case 'unresolved':
			return comparisonReason(comparison.reason);
		case 'unattainable':
			return `Even if every Plugin Run passed, the Change would be only ${formatChange(comparison.ceiling)}. Reconsider this requirement.`;
		case 'passed':
		case 'failed':
		case 'cleared':
			return '';
	}
}
