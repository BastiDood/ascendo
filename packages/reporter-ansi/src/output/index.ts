import {
	absoluteLabel,
	comparisonReason,
	policyLabel,
	enforcementFindings,
	passDrops,
	staleText,
	type Report,
} from '@ascendo/reporter';

import { comparisonLines } from './graders/comparisons.ts';
import { graderLines } from './graders/rates.ts';
import { requirementLines } from './graders/requirements.ts';
import { UNAVAILABLE, formatAttempts } from './notation.ts';
import { checkLines } from './runs/checks.ts';
import { conversationLines } from './runs/conversations.ts';
import { readingLines } from './runs/readings.ts';
import { reuseLines } from './runs/reuse.ts';
import { disclosureLines, pessimizationLines, warnedLines } from './runs/warnings.ts';
import type { Paint } from './table.ts';
import { usageLines } from './usage.ts';
import { pinLines } from './verdicts/pin.ts';
import { roleSections } from './verdicts/roles.ts';

export { formatDate } from './verdicts/pin.ts';
export type { Paint };

/** Show observed pass rate drops before the Role Verdicts so an overall gain cannot hide them. */
export function reportLines(report: Report, paint: Paint) {
	const sections: string[][] = [];
	if (report.stale.length > 0) {
		sections.push([
			paint('yellow', 'Harness Version Mismatches'),
			...report.stale.map(runs =>
				paint(
					'yellow',
					`${staleText(runs, report)} Run with \`--refresh all\` to replace them.`,
				),
			),
		]);
	}

	if (report.globs.length > 0) {
		const globs = report.globs.map(glob => `\`${glob}\``).join(', ');
		sections.push([paint('yellow', `Only the cases that match ${globs}`)]);
	}

	const findings = enforcementFindings(report.cases);
	for (const kind of ['failed', 'unresolved'] as const) {
		const issues = findings[kind];
		if (issues.length === 0) continue;

		const heading =
			kind === 'failed'
				? paint(['bold', 'red'], '⚠ Grader Requirements Failed')
				: paint('yellow', 'Unresolved Evidence');
		sections.push([
			heading,
			...issues.map(issue => {
				if ('blocked' in issue) {
					return `  \`${issue.case}\`  Blocked ${formatAttempts(issue.blocked)}`;
				}
				if (!('grader' in issue)) return `  \`${issue.case}\`  No Counted Plugin Run`;

				const name = `  \`${issue.case}\`  \`${issue.grader}\``;

				if (!('runs' in issue)) {
					const { policy, reason } = issue;
					const note =
						typeof reason === 'undefined' ? '' : ` \u00B7 ${comparisonReason(reason)}`;
					return `${name}  ${policyLabel(policy)}${note}`;
				}

				const { policy, incomplete, unavailable, misses } = issue;
				const gaps = incomplete.filter(attempt => !unavailable.includes(attempt));
				const detail: string[] = [absoluteLabel(policy)];
				if (misses.length > 0) detail.push(`Failed ${formatAttempts(misses)}`);
				if (unavailable.length > 0) {
					detail.push(`${UNAVAILABLE} ${formatAttempts(unavailable)}`);
				}
				if (gaps.length > 0) detail.push(`Incomplete ${formatAttempts(gaps)}`);
				return `${name}  ${detail.join(' \u00B7 ')}`;
			}),
		]);
	}

	const drops = passDrops(report);
	if (drops.length > 0) {
		const lines = drops.map(({ id, reference, from, to, lostMajority }) => {
			const change = `${reference} ${from.passes}/${from.runs} -> Plugin ${to.passes}/${to.runs}`;
			const mark = lostMajority
				? paint(['bold', 'yellow'], '↘ Lost Majority')
				: paint('yellow', '↓');
			return `  \`${id}\`  ${change}  ${mark}`;
		});
		sections.push([paint('bold', 'Pass Rate Drops'), ...lines]);
	}

	if (report.verdicts.length === 0) {
		sections.push([paint('yellow', 'No Run finished. This report has no Verdict.')]);
	}
	sections.push(...roleSections(report, paint));

	const graders = graderLines(report, paint);
	if (graders.length > 0) sections.push(graders);

	const comparisons = comparisonLines(report.cases, paint);
	if (comparisons.length > 0) sections.push(comparisons);

	const requirements = requirementLines(report.cases, paint);
	if (requirements.length > 0) sections.push(requirements);

	const byCase = Map.groupBy(report.runs, ({ case: id }) => id);
	const readings = readingLines(report, paint);
	if (readings.length > 0) sections.push(readings);

	const conversations = conversationLines(report.cases, byCase, paint);
	if (conversations.length > 0) sections.push(conversations);

	const checks = checkLines(report.cases, byCase, paint);
	if (checks.length > 0) sections.push(checks);

	const reuse = reuseLines(report, paint);
	if (reuse.length > 0) sections.push(reuse);

	const pessimized = warnedLines('Pessimized Runs', report, pessimizationLines, paint);
	if (pessimized.length > 0) sections.push(pessimized);

	const disclosed = warnedLines('Disclosed Runs', report, disclosureLines, paint);
	if (disclosed.length > 0) sections.push(disclosed);

	if (typeof report.pin !== 'undefined') {
		sections.push(pinLines(report.pin, report.confidence, paint));
	}

	const usage = usageLines(report, paint);
	if (usage.length > 0) sections.push(usage);

	// A blank line separates the sections.
	const lines: string[] = [];
	for (const section of sections) {
		if (lines.length > 0) lines.push('');
		lines.push(...section);
	}
	return lines;
}
