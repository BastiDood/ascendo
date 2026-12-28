import {
	absoluteLabel,
	comparisonReason,
	policyLabel,
	enforcementFindings,
	type EnforcementIssue,
	type Report,
} from '@ascendo/reporter';

import { UNAVAILABLE, formatAttempts } from '#output/notation.ts';
import type { Paint } from '#output/table.ts';

/** The failed requirements and then the ones that nothing decides yet. */
export function* issueSections(cases: Report['cases'], paint: Paint) {
	const { failed, unresolved } = enforcementFindings(cases);
	if (failed.length > 0) {
		yield [
			paint(['bold', 'red'], '\u26A0 Grader Requirements Failed'),
			...failed.values().map(issue => issueLine(issue)),
		];
	}
	if (unresolved.length > 0) {
		yield [
			paint('yellow', 'Unresolved Evidence'),
			...unresolved.values().map(issue => issueLine(issue)),
		];
	}
}

function issueLine(issue: EnforcementIssue) {
	if ('blocked' in issue) {
		return `  \`${issue.case}\`  Blocked ${formatAttempts(issue.blocked)}`;
	}
	if (!('grader' in issue)) return `  \`${issue.case}\`  No Counted Plugin Run`;

	const name = `  \`${issue.case}\`  \`${issue.grader}\``;

	if (!('runs' in issue)) {
		const { policy, reason } = issue;
		const note = typeof reason === 'undefined' ? '' : ` \u00B7 ${comparisonReason(reason)}`;
		return `${name}  ${policyLabel(policy)}${note}`;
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
