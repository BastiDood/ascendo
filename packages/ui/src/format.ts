const percent = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 0 });
const change = new Intl.NumberFormat('en-US', {
	style: 'percent',
	maximumFractionDigits: 0,
	signDisplay: 'exceptZero',
});
const count = new Intl.NumberFormat('en-US');
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const dollars = new Intl.NumberFormat('en-US', {
	style: 'currency',
	currency: 'USD',
	minimumFractionDigits: 2,
});
/**
 * Scores repeat across thousands of cells and take only a few distinct values. The strings therefore
 * stay cached for the process; the distinct rates of a few reports bound the cache.
 */
const rates = new Map<number, string>();

export function formatRate(rate: number) {
	const cached = rates.get(rate);
	if (typeof cached !== 'undefined') return cached;

	const text = percent.format(rate);
	rates.set(rate, text);
	return text;
}

/** The signed difference of two rates, such as +24%. */
export function formatChange(delta: number) {
	return change.format(delta);
}

export function formatCount(value: number) {
	return count.format(value);
}

export function formatCompact(value: number) {
	return compact.format(value);
}

export function formatDollars(value: number) {
	return dollars.format(value);
}

/** A duration in seconds, such as 72 s. */
export function formatSeconds(seconds: number) {
	return `${seconds} s`;
}

/** A small badge in the classes of `theme.css`; a tone tints it only where the color carries meaning. */
export const TONE = {
	neutral: 'badge tone-neutral',
	positive: 'badge tone-positive',
	info: 'badge tone-info',
	caution: 'badge tone-caution',
	negative: 'badge tone-negative',
};
