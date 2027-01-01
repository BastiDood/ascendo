import { formatRate } from '@ascendo/format';
import { isRepeated, type Reached, type ScoreDrop, type ScorePair } from '@ascendo/reporter';

import { INDENT } from '#output/notation.ts';
import type { Paint } from '#output/table.ts';

/** Each Case whose mean score fell with its scores by Attempt and how often each Condition reached it. */
export function dropLines(drops: readonly ScoreDrop[], paint: Paint) {
	const lines: string[] = [];
	for (const drop of drops) {
		const { id, to, baseline, pin, reached } = drop;
		if (reached.plugin.completed === 0) continue;

		const mark = isRepeated(drop)
			? paint(['bold', 'yellow'], '\u2198 Repeated Drop')
			: paint('yellow', '\u2193');
		const means: string[] = [];
		if (typeof baseline !== 'undefined') means.push(`Baseline ${formatRate(baseline.from)}`);
		if (typeof pin !== 'undefined') means.push(`Pin ${formatRate(pin.from)}`);
		lines.push(
			`${INDENT}\`${id}\`  ${means.join(' \u00B7 ')} -> Plugin ${formatRate(to)}  ${mark}`,
		);

		const details: string[] = [];
		if (drop.bounded) {
			details.push(
				'The minimum drop compares the lowest possible reference score with the highest possible Plugin score.',
			);
		}
		if (typeof baseline !== 'undefined' && baseline.pairs.length > 0) {
			const scores = baseline.pairs.map(pair => pairText(pair)).join(', ');
			details.push(`Baseline -> Plugin by Attempt: ${scores}`);
		}
		details.push(
			`Baseline reached ${reachedText(reached.baseline)}`,
			`Plugin reached ${reachedText(reached.plugin)}`,
		);
		lines.push(paint('dim', `${INDENT}${INDENT}${details.join(' \u00B7 ')}`));
	}

	if (lines.length > 0) lines.unshift(paint('bold', 'Score Drops'));
	return lines;
}

function reachedText({ completed, finished }: Reached) {
	return `${completed}/${finished}`;
}

function pairText({ baseline, plugin }: ScorePair) {
	return `${scoreText(baseline)} -> ${scoreText(plugin)}`;
}

/** A Blocked Run of a Canary has no score. */
function scoreText(score: number | null) {
	return score === null ? 'blocked' : formatRate(score);
}
