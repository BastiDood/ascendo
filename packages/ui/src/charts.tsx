import { formatChange, formatRate, percentChangeSign } from '@ascendo/format';
import { Show } from 'solid-js';
import { cn, tv } from 'tailwind-variants';

import { Badge } from './badge.tsx';
import { TONE_NEUTRAL, TONE_POSITIVE, TONE_NEGATIVE } from './tone.ts';

export const SHIFT_GRID = 'flex flex-wrap items-center gap-1 @max-xs:ml-auto @case-table:contents';
export const SHIFT_VALUES =
	'grid grid-cols-[repeat(3,max-content)] gap-0.5 @case-table:col-span-3 @case-table:grid-cols-subgrid @case-table:ms-4 @case-table:me-1.5 @case-table:gap-x-0.75';
export const RATE_GRID = 'inline-grid grid-cols-[repeat(3,max-content)] items-baseline gap-x-0.75';

const shift = tv({
	slots: { layout: '', track: 'h-3 w-20 shrink-0 self-center overflow-visible', values: '' },
	variants: {
		change: {
			true: {
				layout: SHIFT_GRID,
				track: '@case-table:w-full @max-case-table:me-1 @max-xl:w-14 @2xl:@max-case-table:w-16',
				values: SHIFT_VALUES,
			},
			false: { layout: 'flex items-baseline gap-2', values: RATE_GRID },
		},
	},
	defaultVariants: { change: false },
});

interface ShiftProps {
	/** The reference: the baseline, or the pin. */
	readonly from: number;
	/** The subject: the plugin, or the current run. */
	readonly to: number;
	/** Whether to print the change after the values. */
	readonly change?: true;
}

/** The dots of a shift: hollow for the reference, solid for the subject. Legends reuse them. */
export const DOT_REFERENCE = 'size-2.5 rounded-full border-2 border-muted-foreground bg-card';

export const DOT_SUBJECT = 'size-2.5 rounded-full bg-foreground';
/**
 * Both conditions on one track from 0% to 100%: a hollow dot for the reference, a solid dot for the subject,
 * and a segment between them that is green for a gain and red for a loss.
 */
export function Shift({ from, to, change }: ShiftProps) {
	const { layout, track, values } = shift({ change });
	const start = `${from * 100}%`;
	const end = `${to * 100}%`;

	return (
		<div class={layout()}>
			<svg aria-hidden="true" class={track()}>
				<line x2="100%" y1="50%" y2="50%" class="stroke-border" />
				<line
					x1={start}
					x2={end}
					y1="50%"
					y2="50%"
					stroke-width="2"
					class={to >= from ? 'stroke-score-pass' : 'stroke-score-fail'}
				/>
				<circle
					cx={start}
					cy="50%"
					r="4"
					class="fill-card stroke-muted-foreground stroke-2"
				/>
				<circle cx={end} cy="50%" r="5" class="fill-foreground" />
			</svg>
			<span class={values()}>
				<MetricValues from={formatRate(from)} to={formatRate(to)} />
			</span>
			<Show when={change}>
				<Change delta={to - from} class="@max-case-table:ms-0.5" />
			</Show>
		</div>
	);
}

/** Three cells keep the reference, arrow, and subject aligned across rows. */
export function MetricValues({ from, to }: { from: string; to: string }) {
	return (
		<>
			<span class="justify-self-end text-muted-foreground">{from}</span>
			<span class="justify-self-center text-muted-foreground">{'\u2192'}</span>
			<span class="justify-self-start">{to}</span>
		</>
	);
}

/** Rates rise for a gain. Resource use falls for a gain. The sign always follows the measurement. */
export function Change({
	delta,
	format = formatChange,
	lowerIsBetter = false,
	class: classes,
}: {
	delta: number;
	format?: (delta: number) => string;
	lowerIsBetter?: boolean;
	class?: string;
}) {
	const direction = lowerIsBetter ? -delta : percentChangeSign(delta);
	return <Badge class={cn(changeBadge(direction), classes)}>{format(delta)}</Badge>;
}

type DeltaStyle = typeof deltaStyle.text;
const deltaStyle = tv({
	slots: {
		badge: 'ms-1.25 justify-self-stretch justify-center rounded-md px-1 [corner-shape:squircle]',
		text: '',
	},
	variants: {
		direction: {
			neutral: { badge: TONE_NEUTRAL, text: 'text-muted-foreground' },
			gain: { badge: TONE_POSITIVE, text: 'text-gain' },
			loss: { badge: TONE_NEGATIVE, text: 'text-loss' },
		},
	},
})();

/**
 * The badge of a change by whether it is better: green, red, or neutral for none. Pass the change so
 * that a positive value is better, such as the negated change of a cost.
 */
export const changeBadge = byChange(deltaStyle.badge);

/** The color of the text of a change by whether it is better as `changeBadge` takes it. */
export const changeText = byChange(deltaStyle.text);

function byChange(style: DeltaStyle) {
	const neutral = style({ direction: 'neutral' });
	const gain = style({ direction: 'gain' });
	const loss = style({ direction: 'loss' });

	return (better: number) => {
		if (better === 0) return neutral;
		return better > 0 ? gain : loss;
	};
}
