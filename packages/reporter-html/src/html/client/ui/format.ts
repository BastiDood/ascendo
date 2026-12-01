import { roleLabel, type Role, type RunRecord, type Verdict } from '@ascendo/core';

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
 * Scores repeat across thousands of cells and take only a few distinct values, so the strings stay
 * cached for the process; the distinct rates of a few reports bound the cache.
 */
const rates = new Map<number, string>();

export function formatRate(rate: number) {
	const cached = rates.get(rate);
	if (typeof cached !== 'undefined') return cached;
	const text = percent.format(rate);
	rates.set(rate, text);
	return text;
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

/** A duration in seconds, such as 72 s. */
export function formatSeconds(seconds: number) {
	return `${seconds} s`;
}

/** A small badge in the classes of `report.css`; a tone tints it only where the color carries meaning. */
export const TONE = {
	neutral: 'badge tone-neutral',
	positive: 'badge tone-positive',
	info: 'badge tone-info',
	caution: 'badge tone-caution',
	negative: 'badge tone-negative',
};

/** The badge, the emphasized badge, and the fill of each verdict; the fill takes the color of the badge. */
export const VERDICT_TONE = {
	IMPROVED: { badge: TONE.positive, mark: `${TONE.positive} verdict`, fill: 'bg-gain' },
	SUSTAINED: { badge: TONE.info, mark: `${TONE.info} verdict`, fill: 'bg-info' },
	REGRESSED: { badge: TONE.negative, mark: `${TONE.negative} verdict`, fill: 'bg-loss' },
	INCONCLUSIVE: {
		badge: TONE.caution,
		mark: `${TONE.caution} verdict`,
		fill: 'bg-caution',
	},
} satisfies Record<Verdict, { badge: string; mark: string; fill: string }>;

/** The steps of the score scale, from a pass down to a failure, each with its lowest score. */
export const SCORE_SCALE = [
	{ min: 1, label: 'Pass', fill: 'bg-score-pass' },
	{ min: 0.75, label: 'At Least 75%', fill: 'bg-score-high' },
	{ min: 0.5, label: 'At Least 50%', fill: 'bg-score-mid' },
	{ min: Number.MIN_VALUE, label: 'Partial', fill: 'bg-score-low' },
	{ min: 0, label: 'Fail', fill: 'bg-score-fail' },
] as const;

/** The fill of the step of the score scale that holds a score. */
export function scoreFill(score: number) {
	const { fill } = SCORE_SCALE.find(({ min }) => score >= min) ?? SCORE_SCALE[4];
	return fill;
}

/** A role as the page titles it, such as `Targets`. */
export function roleTitle(role: Role) {
	const label = roleLabel(role);
	return `${label.charAt(0).toUpperCase()}${label.slice(1)}`;
}

/** What the means of a comparison with the control show: the control first, then the treatment. */
export const COMPARED = `${armLabel('baseline')} → ${armLabel('plugin')}`;

/** The arms as the glossary names them: the plugins are the treatment, and their absence is the control. */
export function armLabel(arm: RunRecord['arm']) {
	switch (arm) {
		case 'plugin':
			return 'Treatment';
		case 'baseline':
			return 'Control';
	}
}
