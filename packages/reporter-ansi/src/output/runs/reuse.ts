import { conditionLabel, excerptLabel, type Report, type Reuse } from '@ascendo/reporter';

import { prepareTable, type Cell, type Paint } from '#output/table.ts';

/**
 * Whether each case reused the stored sessions of each condition. The dependencies whose change ran
 * them again follow. A condition that a stop cut off before its lookup stays blank.
 */
export function reuseLines({ cases }: Report, paint: Paint) {
	if (cases.length === 0) return [];

	const table = prepareTable({
		header: ['Case', conditionLabel('baseline'), conditionLabel('plugin'), 'Changed'],
		numeric: [false, false, false, false],
		rows: cases.map(({ id, reuse: { baseline, plugin } }) => {
			const changed = new Set<string>();
			for (const reuse of [baseline, plugin]) {
				if (reuse?.type !== 'changed') continue;
				for (const excerpt of reuse.excerpts) changed.add(excerpt);
			}

			return [
				{ text: `\`${id}\`` },
				reuseCell(baseline),
				reuseCell(plugin),
				{
					text: changed
						.values()
						.map(excerpt => `\`${excerptLabel(excerpt)}\``)
						.toArray()
						.join(', '),
				},
			];
		}),
	});
	return [paint('bold', 'Session Reuse'), ...table.render(paint)];
}

function reuseCell(reuse: Reuse | undefined) {
	if (typeof reuse === 'undefined') return { text: '' } satisfies Cell;
	switch (reuse.type) {
		case 'reused':
			return { text: 'Reused', format: 'dim' } satisfies Cell;
		case 'new':
			return { text: 'New', format: 'yellow' } satisfies Cell;
		case 'forced':
			return { text: 'Forced', format: 'yellow' } satisfies Cell;
		case 'changed':
			return { text: 'Changed', format: 'yellow' } satisfies Cell;
		case 'unreadable':
			return { text: 'Unreadable', format: 'yellow' } satisfies Cell;
		case 'unscored':
			return { text: 'Unscored', format: 'yellow' } satisfies Cell;
		case 'stranded':
			return { text: 'Stranded', format: 'yellow' } satisfies Cell;
		case 'errored':
			return { text: 'Errored', format: 'yellow' } satisfies Cell;
	}
}
