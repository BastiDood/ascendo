import { formatChange, formatRate } from '@ascendo/format';
import { cn } from 'tailwind-variants';

import { TONE } from './tone.ts';

interface ShiftProps {
	/** The reference: the baseline, or the pin; absent without one. */
	readonly from: number | undefined;
	/** The subject: the plugin, or the current run. */
	readonly to: number | undefined;
	/** Whether to print the change after the values. */
	readonly change?: true;
}

/** The dots of a shift: hollow for the reference, solid for the subject. Legends reuse them. */
export const DOT = {
	reference: 'size-2.5 rounded-full border-2 border-muted-foreground bg-card',
	subject: 'size-2.5 rounded-full bg-foreground',
};

/**
 * Both conditions on one track from 0% to 100%: a hollow dot for the reference, a solid dot for the subject,
 * and a segment between them that is green for a gain and red for a loss.
 */
export function Shift({ from, to, change }: ShiftProps) {
	return typeof to === 'undefined' ? null : (
		<div class="flex items-baseline gap-3">
			<div class="relative h-3 w-28 shrink-0 self-center">
				<div class="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-border" />
				{typeof from === 'undefined' ? null : <Segment from={from} to={to} />}
				{typeof from === 'undefined' ? null : (
					<span
						class={cn('absolute top-1/2 -translate-1/2', DOT.reference)}
						style={{ left: `${from * 100}%` }}
					/>
				)}
				<span
					class={cn('absolute top-1/2 -translate-1/2', DOT.subject)}
					style={{ left: `${to * 100}%` }}
				/>
			</div>
			<span>
				{typeof from === 'undefined' ? null : (
					<span class="text-muted-foreground">
						{formatRate(from)} {'→'}{' '}
					</span>
				)}
				{formatRate(to)}
			</span>
			{change === true && typeof from !== 'undefined' ? <Change delta={to - from} /> : null}
		</div>
	);
}

/** A difference of two rates as a badge: green for a gain, red for a loss, and neutral for none. */
export function Change({ delta }: { delta: number }) {
	return <span class={changeBadge(delta)}>{formatChange(delta)}</span>;
}

/**
 * The badge of a change by whether it is better: green, red, or neutral for none. Pass the change so
 * that a positive value is better, such as the negated change of a cost.
 */
export function changeBadge(better: number) {
	if (better > 0) return TONE.positive;
	return better < 0 ? TONE.negative : TONE.neutral;
}

/** The color of the text of a change by whether it is better as `changeBadge` takes it. */
export function changeText(better: number) {
	if (better > 0) return 'text-gain';
	return better < 0 ? 'text-loss' : 'text-muted-foreground';
}

/** The segment between the two dots of a shift, colored by its direction. */
function Segment({ from, to }: { from: number; to: number }) {
	const low = Math.min(from, to);
	return (
		<div
			class={cn(
				'absolute top-1/2 h-0.5 -translate-y-1/2 rounded-full',
				to >= from ? 'bg-score-pass' : 'bg-score-fail',
			)}
			style={{ left: `${low * 100}%`, width: `${Math.abs(to - from) * 100}%` }}
		/>
	);
}
