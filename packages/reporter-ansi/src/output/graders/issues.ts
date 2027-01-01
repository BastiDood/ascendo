import { formatChange } from '@ascendo/format';
import {
	absoluteLabel,
	comparisonReason,
	policyLabel,
	summaryIssues,
	type EnforcementIssue,
	type Report,
} from '@ascendo/reporter';

import { UNAVAILABLE, formatAttempts } from '#output/notation.ts';
import type { Paint } from '#output/table.ts';

/** Keep unresolved reference requirements in Grader Comparisons. */
export function* issueSections(
	{ cases }: Report,
	byCase: ReadonlyMap<string, Report['runs']>,
	paint: Paint,
) {
	const { failed, pluginGaps, referenceGaps } = summaryIssues(cases, id => byCase.get(id));
	if (failed.length > 0) {
		yield [
			paint(['bold', 'red'], '\u26A0 Grader Requirements Failed'),
			...failed.map(issue => issueLine(issue)),
		];
	}

	if (pluginGaps.length > 0) {
		yield [
			paint('yellow', 'Unresolved Plugin Evidence'),
			...pluginGaps.map(issue => issueLine(issue)),
		];
	}

	const { length: references } = referenceGaps;
	if (references > 0) {
		const noun = references === 1 ? 'requirement is' : 'requirements are';
		yield [
			paint('dim', `${references} comparison ${noun} Unresolved. See Grader Comparisons.`),
		];
	}
}

function issueLine(issue: EnforcementIssue) {
	if (typeof issue.grader === 'undefined') return `  \`${issue.case}\`  No Counted Plugin Run`;

	const name = `  \`${issue.case}\`  \`${issue.grader}\``;

	if (!('runs' in issue)) {
		const label = `${name}  ${policyLabel(issue.policy)}`;

		if ('ceiling' in issue) {
			return `${label} \u00B7 The requirement is unattainable. The maximum possible Change is ${formatChange(issue.ceiling)}.`;
		}
		return 'reason' in issue ? `${label} \u00B7 ${comparisonReason(issue.reason)}` : label;
	}

	const { policy, interrupted, incomplete, unavailable, misses } = issue;
	const gaps = incomplete.filter(attempt => !unavailable.includes(attempt));
	const detail: string[] = [absoluteLabel(policy)];
	if (misses.length > 0) detail.push(`Failed ${formatAttempts(misses)}`);
	if (unavailable.length > 0) detail.push(`${UNAVAILABLE} ${formatAttempts(unavailable)}`);
	if (gaps.length > 0) detail.push(`Incomplete ${formatAttempts(gaps)}`);
	if (interrupted > 0) detail.push(`${interrupted} Interrupted`);
	return `${name}  ${detail.join(' \u00B7 ')}`;
}
