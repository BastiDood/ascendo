import type { CaseShift } from '@ascendo/ui/shift-plot.tsx';

import type { CaseRow } from './runs.ts';

const MEASURES = ['Cost', 'Tokens', 'Duration', 'Turns'] as const;

export type ShiftViews = ReturnType<typeof shiftsOf>;

/** Each view needs at least one Case with both means in both Conditions. */
export function shiftsOf(rows: Iterable<CaseRow>) {
	const views = MEASURES.map(measure => ({ measure, shifts: new Array<CaseShift>() }));
	for (const { summary, baseline, means } of rows) {
		const from = summary.baseline.summary.mean;
		const to = summary.plugin.summary.mean;
		if (typeof from !== 'number' || typeof to !== 'number') continue;
		for (const { measure, shifts } of views) {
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
