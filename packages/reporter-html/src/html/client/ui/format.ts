import type { Verdict } from '@ascendo/core';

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
const date = new Intl.DateTimeFormat('en-US', {
	dateStyle: 'medium',
	timeStyle: 'short',
	timeZone: 'UTC',
});

export function formatRate(rate: number) {
	return percent.format(rate);
}

/** The difference of two rates, with its sign, such as +24%. */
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

/** A report starts in UTC, so its date does not depend on the time zone of the reader. */
export function formatDate(iso: string) {
	return `${date.format(new Date(iso))} UTC`;
}

/** A small badge; a tone tints it only where the color carries meaning. */
const BADGE =
	'inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs leading-none font-medium whitespace-nowrap';

export const TONE = {
	neutral: `${BADGE} border-border text-foreground`,
	positive: `${BADGE} border-gain/40 bg-gain/10 text-gain dark:bg-gain/15`,
	info: `${BADGE} border-sky-600/30 bg-sky-500/10 text-sky-800 dark:border-sky-400/40 dark:bg-sky-400/15 dark:text-sky-300`,
	caution: `${BADGE} border-amber-600/35 bg-amber-500/10 text-amber-800 dark:border-amber-400/40 dark:bg-amber-400/15 dark:text-amber-300`,
	negative: `${BADGE} border-loss/40 bg-loss/10 text-loss dark:bg-loss/15`,
};

/** The badge and the fill of each verdict. */
export const VERDICT_TONE = {
	IMPROVED: { badge: TONE.positive, fill: 'bg-score-pass' },
	SUSTAINED: { badge: TONE.info, fill: 'bg-sky-500' },
	REGRESSED: { badge: TONE.negative, fill: 'bg-score-fail' },
	INCONCLUSIVE: { badge: TONE.caution, fill: 'bg-amber-500' },
} satisfies Record<Verdict, { badge: string; fill: string }>;

/** The fill of a score, from a failure through a partial score to a pass. */
export function scoreFill(score: number) {
	if (score >= 1) return 'bg-score-pass';
	if (score >= 0.75) return 'bg-score-high';
	if (score >= 0.5) return 'bg-score-mid';
	return score > 0 ? 'bg-score-low' : 'bg-score-fail';
}
