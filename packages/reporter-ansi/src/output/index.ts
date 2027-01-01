import {
	missingVerdictText,
	prerequisiteGroups,
	scoreDrops,
	staleText,
	type Report,
} from '@ascendo/reporter';

import { comparisonLines } from './graders/comparisons.ts';
import { issueSections } from './graders/issues.ts';
import { graderLines } from './graders/rates.ts';
import { requirementLines } from './graders/requirements.ts';
import { checkLines, prerequisiteLines } from './runs/checks.ts';
import { conversationLines } from './runs/conversations.ts';
import { dropLines } from './runs/drops.ts';
import { readingLines } from './runs/readings.ts';
import { reuseLines } from './runs/reuse.ts';
import { disclosureLines, pessimizationLines, warnedLines } from './runs/warnings.ts';
import type { Paint } from './table.ts';
import { usageLines } from './usage.ts';
import { pinLines } from './verdicts/pin.ts';
import { roleSections, saturatedLines } from './verdicts/roles.ts';

export { formatDate } from './verdicts/pin.ts';
export type { Paint };

/** A blank line separates the sections. One without lines has nothing to say. */
export function reportLines(report: Report, paint: Paint) {
	const lines: string[] = [];
	for (const section of sectionsOf(report, paint)) {
		if (section.length === 0) continue;
		if (lines.length > 0) lines.push('');
		lines.push(...section);
	}
	return lines;
}

/** Show observed score drops before the Role Verdicts so an overall gain cannot hide them. */
function* sectionsOf(report: Report, paint: Paint) {
	const { cases, runs, pin } = report;
	const byCase = Map.groupBy(runs, ({ case: id }) => id);
	const prerequisite = Map.groupBy(prerequisiteGroups(runs), ({ condition }) => condition);
	yield staleLines(report, paint);
	yield globLines(report, paint);
	yield missingLines(report, paint);
	yield* issueSections(report, byCase, paint);
	yield prerequisiteLines(prerequisite.get('plugin') ?? [], paint);
	yield dropLines(scoreDrops(report), paint);
	yield* roleSections(report, paint);
	yield saturatedLines(cases, paint);
	yield graderLines(report, paint);
	yield comparisonLines(cases, paint);
	yield requirementLines(cases, paint);
	yield readingLines(report, paint);
	yield conversationLines(cases, byCase, paint);
	yield prerequisiteLines(prerequisite.get('baseline') ?? [], paint);
	yield checkLines(cases, byCase, paint);
	yield reuseLines(report, paint);
	yield warnedLines('Pessimized Runs', report, pessimizationLines, paint);
	yield warnedLines('Disclosed Runs', report, disclosureLines, paint);
	if (typeof pin !== 'undefined') yield pinLines(pin, report.confidence, paint);
	yield usageLines(report, paint);
}

function staleLines(report: Report, paint: Paint) {
	return report.stale.length === 0
		? []
		: [
				paint('yellow', 'Harness Version Mismatches'),
				...report.stale.map(runs =>
					paint(
						'yellow',
						`${staleText(runs, report)} Run with \`--refresh all\` to replace them.`,
					),
				),
			];
}

function globLines({ globs }: Report, paint: Paint) {
	const names = globs.map(glob => `\`${glob}\``).join(', ');
	return globs.length === 0 ? [] : [paint('yellow', `Only the cases that match ${names}`)];
}

function missingLines(report: Report, paint: Paint) {
	const text = missingVerdictText(report);
	return typeof text === 'undefined' ? [] : [paint(['bold', 'red'], 'No Verdict'), text];
}
