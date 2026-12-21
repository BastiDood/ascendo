import { formatChange, formatRate, percentChangeSign } from '@ascendo/format';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { cn, tv } from 'tailwind-variants';

import { Badge } from './badge.tsx';
import { TONE_NEUTRAL, TONE_POSITIVE, TONE_NEGATIVE } from './tone.ts';

export const SHIFT_GRID = cn(
	'flex flex-wrap items-center gap-1 @max-xs:ml-auto',
	'@case-table:grid @case-table:grid-cols-[5.375rem_5.5ch_0.875em_5.5ch_1fr] @case-table:items-baseline @case-table:gap-x-0.75',
);
export const RATE_GRID = 'inline-grid grid-cols-[5.5ch_0.875em_5.5ch] items-baseline gap-x-0.75';

const shift = tv({
	slots: { layout: '', track: 'h-3 w-20 shrink-0 self-center overflow-visible', values: '' },
	variants: {
		change: {
			true: {
				layout: SHIFT_GRID,
				track: '@max-case-table:mr-1 @max-xl:w-14 @2xl:@max-case-table:w-16',
				values: 'grid grid-cols-[max-content_0.875em_max-content] gap-0.5 @case-table:contents',
			},
			false: { layout: 'flex items-baseline gap-2', values: RATE_GRID },
		},
	},
	defaultVariants: { change: false },
});

interface ShiftProps {
	/** The reference: the baseline, or the pin; absent without one. */
	readonly from: number | undefined;
	/** The subject: the plugin, or the current run. */
	readonly to: number | undefined;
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
	if (typeof to === 'undefined') return null;

	const { layout, track, values } = shift({ change });
	const end = to * 80;
	let start: number | undefined;
	let stroke: string | undefined;
	let label: string | undefined;
	let badge: JSX.Element;
	if (typeof from === 'number') {
		start = from * 80;
		stroke = end >= start ? 'stroke-score-pass' : 'stroke-score-fail';
		label = formatRate(from);
		if (change === true) badge = <Change delta={to - from} class="@max-case-table:ms-0.5" />;
	}

	return (
		<div class={layout()}>
			<svg aria-hidden="true" viewBox="0 0 80 12" class={track()}>
				<line x2="80" y1="6" y2="6" class="stroke-border" />
				<Show when={typeof start === 'number'}>
					<line x1={start} x2={end} y1="6" y2="6" stroke-width="2" class={stroke} />
					<circle
						cx={start}
						cy="6"
						r="4"
						class="fill-card stroke-muted-foreground stroke-2"
					/>
				</Show>
				<circle cx={end} cy="6" r="5" class="fill-foreground" />
			</svg>
			<span class={values()}>
				<Show when={typeof label === 'string'}>
					<span class="justify-self-end text-muted-foreground">{label}</span>{' '}
					<span class="justify-self-center text-muted-foreground">{'→'}</span>{' '}
				</Show>
				<span class="justify-self-start only:col-start-3">{formatRate(to)}</span>
			</span>
			{badge}
		</div>
	);
}

/** A difference of two rates as a badge: green for a gain, red for a loss, and neutral for none. */
export function Change({
	delta,
	format = formatChange,
	class: classes,
}: {
	delta: number;
	format?: typeof formatChange;
	class?: string;
}) {
	return (
		<Badge class={cn(changeBadge(percentChangeSign(delta)), classes)}>{format(delta)}</Badge>
	);
}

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

function byChange(style: typeof deltaStyle.text) {
	const neutral = style({ direction: 'neutral' });
	const gain = style({ direction: 'gain' });
	const loss = style({ direction: 'loss' });

	return (better: number) => {
		if (better === 0) return neutral;
		return better > 0 ? gain : loss;
	};
}
