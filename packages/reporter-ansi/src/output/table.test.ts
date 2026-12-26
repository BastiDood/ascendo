import { expect, test } from 'vitest';

import { alignedWidths, prepareTable } from './table.ts';

test('aligns the retained columns of tables with different widths', () => {
	expect.assertions(1);
	const current = prepareTable({
		header: ['Run', 'Cache', 'Cost'],
		numeric: [false, true, true],
		rows: [[{ text: 'Plugin' }, { text: '-' }, { text: '5' }]],
	});
	const pinned = prepareTable({
		header: ['Run', 'Cost', 'Change'],
		numeric: [false, true, true],
		rows: [[{ text: 'Pinned' }, { text: '10000' }, { text: '+1' }]],
	});
	const widths = alignedWidths(2, [current.widths, pinned.widths]);
	expect([current, pinned].map(table => table.render((_, text) => text, widths))).toStrictEqual([
		['Run      Cost', 'Plugin      5'],
		['Run      Cost  Change', 'Pinned  10000      +1'],
	]);
});
