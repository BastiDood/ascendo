import { cn } from 'tailwind-variants';

const FAIL = { min: 0, label: 'Fail', fill: 'bg-score-fail' } as const;

/** The steps of the score scale from a pass down to a failure. Each step has its lowest score. */
export const SCORE_SCALE = [
	{ min: 1, label: 'Pass', fill: 'bg-score-pass' },
	{ min: 0.75, label: 'At Least 75%', fill: 'bg-score-high' },
	{ min: 0.5, label: 'At Least 50%', fill: 'bg-score-mid' },
	{ min: Number.MIN_VALUE, label: 'Partial', fill: 'bg-score-low' },
	FAIL,
] as const;

/** The fill of the step of the score scale that holds a score. */
export function scoreFill(score: number) {
	const { fill } = SCORE_SCALE.find(({ min }) => score >= min) ?? FAIL;
	return fill;
}

/** One attempt as a cell in a fill, such as the fill of its score. */
export function Cell({ fill, title }: { fill: string; title?: string }) {
	return <span class={cn('block size-2.5 shrink-0 rounded-xs', fill)} title={title} />;
}

export const UNAVAILABLE_MARK =
	'inline-grid size-2.5 shrink-0 place-items-center rounded-xs border border-muted-foreground bg-muted text-muted-foreground after:h-px after:w-1.5 after:bg-current';

/** A check could not be evaluated with the available Evidence. */
export function UnavailableMark() {
	return <span aria-hidden="true" class={UNAVAILABLE_MARK} />;
}
