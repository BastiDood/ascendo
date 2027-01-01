/** The percents of rates by fraction digits. */
const PERCENT_RATE_FORMAT = percentFormats('auto');

/** The signed percents of the differences of rates by fraction digits. */
const PERCENT_CHANGE_FORMAT = percentFormats('exceptZero');

type PercentFormats = ReturnType<typeof percentFormats>;
function percentFormats(signDisplay: 'auto' | 'exceptZero') {
	return { whole: format(0), tenths: format(1), hundredths: format(2) };
	function format(digits: number) {
		return new Intl.NumberFormat('en-US', {
			style: 'percent',
			minimumFractionDigits: digits,
			maximumFractionDigits: digits,
			signDisplay,
		});
	}
}

/** How far a percent may lie from a whole number and still count as exact. */
const EXACT = 1e-9;

/** The smallest percent that rounds to 10.00 at two fraction digits and thus needs only one. */
const TENS = 9.995;
const count = new Intl.NumberFormat('en-US');
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const dollars = new Intl.NumberFormat('en-US', {
	style: 'currency',
	currency: 'USD',
	minimumFractionDigits: 2,
});
const dollarChange = new Intl.NumberFormat('en-US', {
	style: 'currency',
	currency: 'USD',
	minimumFractionDigits: 2,
	signDisplay: 'exceptZero',
});
const duration = new Intl.DurationFormat('en-US', { style: 'narrow' });

/**
 * Scores repeat across thousands of cells and take only a few distinct values. The strings therefore
 * stay cached for the process; the distinct rates of a few reports bound the cache.
 */
const rates = new Map<number, string>();

/** The range of mean credit across counted Runs. */
export function formatMeanScore({
	mean,
	totalUpper,
	runs,
}: {
	readonly mean?: number;
	readonly totalUpper?: number;
	readonly runs: number;
}) {
	if (typeof mean === 'undefined') return '';

	return typeof totalUpper === 'undefined'
		? formatRate(mean)
		: formatScore(mean, totalUpper / runs);
}

/** Exact credit or the endpoints that the Evidence permits. */
export function formatScore(score: number, upper?: number) {
	const lower = formatRate(score);
	return typeof upper === 'undefined' ? lower : `${lower.slice(0, -1)}\u2013${formatRate(upper)}`;
}

/**
 * A whole percent prints bare, such as 0%, 50%, or 100%. Any other rate prints rounded to 3 digits,
 * such as 1.23%, 12.3%, or 100.0%. A rounded rate thus never looks exact.
 */
export function formatRate(rate: number) {
	const cached = rates.get(rate);
	if (typeof cached !== 'undefined') return cached;

	const text = percentText(rate, PERCENT_RATE_FORMAT);
	rates.set(rate, text);
	return text;
}

export { formatPassRateChange as formatGain };

/** Fractional pass rate changes keep two decimal places throughout a Grader column. */
export function formatPassRateChange(change?: number) {
	return typeof change === 'undefined' ? '' : percentText(change, PERCENT_CHANGE_FORMAT, 2);
}

/** Both percentage formats round a change below half a hundredth of a percent to zero. */
export function percentChangeSign(delta: number) {
	const percent = delta * 100;
	return Math.abs(percent) < 0.005 ? 0 : Math.sign(percent);
}

/** The signed difference of two rates, such as +24% or -1.25%. It rounds as `formatRate` does. */
export function formatChange(delta: number) {
	return percentText(delta, PERCENT_CHANGE_FORMAT);
}

function percentText(
	value: number,
	{ whole, tenths, hundredths }: PercentFormats,
	minimumDigits: 1 | 2 = 1,
) {
	const percent = value * 100;
	if (Math.abs(percent - Math.round(percent)) < EXACT) return whole.format(value);

	const formatter = minimumDigits === 2 || Math.abs(percent) < TENS ? hundredths : tenths;
	return formatter.format(value);
}

/** A missing sample has no pass rate. */
export function formatPassCount(count?: { readonly passes: number; readonly runs: number }) {
	return typeof count === 'undefined' || count.runs === 0 ? '' : `${count.passes}/${count.runs}`;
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

/** A signed difference of two amounts, such as +$0.04. */
export function formatDollarChange(value: number) {
	return dollarChange.format(value);
}

/** A duration in seconds, such as 72s. */
export function formatSeconds(seconds: number) {
	return `${seconds}s`;
}

/**
 * A duration in its two largest units, such as 45s, 1m 12s, or 1h 2m. A duration of an hour or more
 * drops its seconds.
 */
export function formatDuration(seconds: number) {
	const hours = Math.floor(seconds / 3600);
	const minutes = Math.floor((seconds % 3600) / 60);
	return duration.format(hours > 0 ? { hours, minutes } : { minutes, seconds: seconds % 60 });
}
