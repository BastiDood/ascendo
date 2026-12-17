import { formatChange, formatRate, percentChangeSign } from '@ascendo/format';
import { cn } from 'tailwind-variants';

import { TONE_NEUTRAL, TONE_POSITIVE, TONE_NEGATIVE } from './tone.ts';

export const SHIFT_GRID =
	'grid grid-cols-[5.375rem_5.5ch_0.875em_5.5ch_1fr] items-baseline gap-x-0.75 @max-[52rem]:w-61 @max-[38rem]:w-39 @max-[38rem]:grid-cols-[5.5ch_0.875em_5.5ch_1fr] @max-[38rem]:[&>div]:hidden';
export const RATE_GRID = 'inline-grid grid-cols-[5.5ch_0.875em_5.5ch] items-baseline gap-x-0.75';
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
	return typeof to === 'undefined' ? null : (
		<div class={change === true ? SHIFT_GRID : 'flex items-baseline gap-2'}>
			<div class="relative h-3 w-20 shrink-0 self-center">
				<div class="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-border" />
				{typeof from === 'undefined' ? null : <Segment from={from} to={to} />}
				{typeof from === 'undefined' ? null : (
					<span
						class={cn('absolute top-1/2 -translate-1/2', DOT_REFERENCE)}
						style={{ left: `${from * 100}%` }}
					/>
				)}
				<span
					class={cn('absolute top-1/2 -translate-1/2', DOT_SUBJECT)}
					style={{ left: `${to * 100}%` }}
				/>
			</div>
			<span class={cn('shift-values', change === true ? 'contents' : RATE_GRID)}>
				{typeof from === 'undefined' ? null : (
					<>
						<span class="justify-self-end text-muted-foreground">
							{formatRate(from)}
						</span>{' '}
						<span class="justify-self-center text-muted-foreground">{'→'}</span>{' '}
					</>
				)}
				<span class="justify-self-start only:col-start-3">{formatRate(to)}</span>
			</span>
			{change === true && typeof from !== 'undefined' ? <Change delta={to - from} /> : null}
		</div>
	);
}

/** A difference of two rates as a badge: green for a gain, red for a loss, and neutral for none. */
export function Change({
	delta,
	format = formatChange,
}: {
	delta: number;
	format?: typeof formatChange;
}) {
	return <span class={changeBadge(percentChangeSign(delta))}>{format(delta)}</span>;
}

/**
 * The badge of a change by whether it is better: green, red, or neutral for none. Pass the change so
 * that a positive value is better, such as the negated change of a cost.
 */
export function changeBadge(better: number) {
	return cn(
		{
			[TONE_NEUTRAL]: better === 0,
			[TONE_POSITIVE]: better > 0,
			[TONE_NEGATIVE]: better < 0,
		},
		'ms-1.25 justify-self-stretch justify-center rounded-md px-1 [corner-shape:squircle]',
	);
}

/** The color of the text of a change by whether it is better as `changeBadge` takes it. */
export function changeText(better: number) {
	return cn({
		'text-muted-foreground': better === 0,
		'text-gain': better > 0,
		'text-loss': better < 0,
	});
}

/** The segment between the two dots of a shift, colored by its direction. */
function Segment({ from, to }: { from: number; to: number }) {
	const low = Math.min(from, to);
	return (
		<div
			class={cn('absolute top-1/2 h-0.5 -translate-y-1/2 rounded-full', 'bg-score-fail', {
				'bg-score-pass': to >= from,
			})}
			style={{ left: `${low * 100}%`, width: `${Math.abs(to - from) * 100}%` }}
		/>
	);
}
