import { MEASURES, type CaseShift } from '@ascendo/ui/shift-plot.tsx';

import { TOKENS } from '#render/page/ui/tokens.ts';

import type { CaseRow } from './runs.ts';

export type ShiftViews = ReturnType<typeof shiftsOf>;

/** Each view needs at least one Case with both means in both Conditions. */
export function shiftsOf(rows: Iterable<CaseRow>) {
	const views = MEASURES.map(measure => ({ measure, shifts: new Array<CaseShift>() }));
	for (const { summary, baseline, means } of rows) {
		if (
			typeof summary.baseline.summary.totalUpper === 'number' ||
			typeof summary.plugin.summary.totalUpper === 'number'
		) {
			continue;
		}

		const from = summary.baseline.summary.mean;
		const to = summary.plugin.summary.mean;
		if (typeof from !== 'number' || typeof to !== 'number') continue;
		for (const { measure, shifts } of views) {
			if (measure === 'Tokens') {
				const before = baseline.means.Tokens;
				const after = means.Tokens;
				if (before === null || after === null) continue;
				shifts.push({
					id: summary.id,
					baseline: { score: from, value: before.total },
					plugin: { score: to, value: after.total },
					breakdown: TOKENS.map(({ key, label }) => ({
						label,
						change: after.categories[key] - before.categories[key],
					})),
				});
				continue;
			}

			const before = baseline.means[measure];
			const after = means[measure];
			if (before === null || after === null) continue;
			shifts.push({
				id: summary.id,
				baseline: { score: from, value: before },
				plugin: { score: to, value: after },
			});
		}
	}
	return views.filter(({ shifts }) => shifts.length > 0);
}
