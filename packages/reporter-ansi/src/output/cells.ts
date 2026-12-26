import { formatChange, formatRate, percentChangeSign } from '@ascendo/format';

import type { Cell } from './table.ts';

/** An unknown rate stays blank. */
export function rateText(rate: number | undefined, absent = '') {
	return typeof rate === 'undefined' ? absent : formatRate(rate);
}

export function changeCell(delta: number | undefined, format = deltaText) {
	const text = format(delta);

	if (typeof delta === 'undefined') return { text };

	const badge = `[${text}]`;
	const sign = percentChangeSign(delta);
	return sign === 0
		? { text: badge }
		: ({ text: badge, format: sign < 0 ? 'red' : 'green' } satisfies Cell);
}

/** An unknown difference stays blank. */
function deltaText(delta: number | undefined) {
	return typeof delta === 'undefined' ? '' : formatChange(delta);
}
