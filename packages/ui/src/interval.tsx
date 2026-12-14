import { formatChange, formatRate } from '@ascendo/format';
import { scaleLinear } from 'd3-scale';
import { Show } from 'solid-js';
import { cn } from 'tailwind-variants';

/** The span of an axis of changes, symmetric around no change. Every interval plot of a table shares it. */
export interface Domain {
	readonly extent: number;
}

/** The bounds of a confidence interval of a change. */
export interface Interval {
	readonly lower: number;
	readonly upper: number;
}

interface IntervalPlotProps {
	readonly domain: Domain;
	/** The change that the whole interval must lie above. */
	readonly floor: number;
	readonly interval: Interval | undefined;
	readonly estimate: number | undefined;
	/** The background class of the bar and the dot, such as `bg-gain`. */
	readonly fill: string;
	readonly confidence: number;
}

/**
 * A forest plot row. Gridlines continue the ticks of the axis through the row. A stronger line marks
 * no change. A dashed line marks the floor. A capped bar spans the confidence interval of the change.
 * A dot marks its estimate. The estimate labels its dot. Each bound labels its cap.
 */
export function IntervalPlot({
	domain,
	floor,
	interval,
	estimate,
	fill,
	confidence,
}: IntervalPlotProps) {
	const at = positionOf(domain, floor);
	return (
		<div class="relative h-10 w-full min-w-64 whitespace-nowrap">
			{ticksOf(domain).map(tick => (
				<div
					class={cn('absolute inset-y-0 w-px', 'bg-border', {
						'bg-foreground/50': tick === 0,
					})}
					style={{ left: positionOf(domain, tick) }}
				/>
			))}
			<div class="absolute inset-y-0 left-0 bg-loss/5" style={{ width: at }} />
			<div
				class="absolute inset-y-1.5 border-l-2 border-dashed border-loss"
				style={{ left: at }}
				title={`The floor is ${formatChange(floor)}. The whole interval must lie above it.`}
			/>
			<Show when={interval} keyed>
				{({ lower, upper }) => (
					<div
						class="absolute inset-y-0"
						style={{
							left: positionOf(domain, lower),
							width: `calc(${positionOf(domain, upper)} - ${positionOf(domain, lower)})`,
						}}
						title={`The change lies between ${formatChange(lower)} and ${formatChange(upper)} with ${formatRate(confidence)} confidence.`}
					>
						<IntervalBar fill={fill} />
						<span class="absolute top-1/2 right-full mr-1 -translate-y-1/2 rounded-sm bg-card px-0.5 py-px text-xs leading-none text-muted-foreground">
							{formatChange(lower)}
						</span>
						<span class="absolute top-1/2 left-full ml-1 -translate-y-1/2 rounded-sm bg-card px-0.5 py-px text-xs leading-none text-muted-foreground">
							{formatChange(upper)}
						</span>
					</div>
				)}
			</Show>
			{typeof estimate === 'undefined' ? null : (
				<>
					<div
						class={cn(
							'absolute top-1/2 size-3 -translate-1/2 rounded-full ring-2 ring-card',
							fill,
						)}
						style={{ left: positionOf(domain, estimate) }}
						title={`The estimated change is ${formatChange(estimate)}.`}
					/>
					<span
						class="absolute top-0 -translate-x-1/2 rounded-sm bg-card px-0.5 py-px text-xs leading-none font-semibold"
						style={{ left: positionOf(domain, estimate) }}
					>
						{formatChange(estimate)}
					</span>
				</>
			)}
		</div>
	);
}

/** A capped bar across its box as the interval plots and their keys draw it. */
export function IntervalBar({ fill }: { fill: string }) {
	return (
		<>
			<span
				class={cn('absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full', fill)}
			/>
			<span class={cn('absolute top-1/2 left-0 h-3 w-0.5 -translate-y-1/2', fill)} />
			<span class={cn('absolute top-1/2 right-0 h-3 w-0.5 -translate-y-1/2', fill)} />
		</>
	);
}

/** The tick labels over the interval plots of a table. */
export function IntervalAxis({ domain }: { domain: Domain }) {
	return (
		<div class="relative h-4 w-full min-w-64 text-xs text-muted-foreground">
			{ticksOf(domain).map(tick => (
				<span
					class={cn('absolute whitespace-nowrap', anchorOf(domain, tick))}
					style={{ left: positionOf(domain, tick) }}
				>
					{formatChange(tick)}
				</span>
			))}
		</div>
	);
}

/** The ticks of the axis: every 25 points, or every 50 on a wide axis. */
function ticksOf({ extent }: Domain) {
	const step = extent > 1 ? 0.5 : 0.25;
	return Array.from({ length: (2 * extent) / step + 1 }, (_, index) => index * step - extent);
}

/** Where a tick label sits on its tick. The labels at the ends stay inside the axis. */
function anchorOf({ extent }: Domain, tick: number) {
	if (tick === -extent) return '';
	return tick === extent ? '-translate-x-full' : '-translate-x-1/2';
}

/** Where a change sits on the axis as a percentage of its width. A change beyond the axis sits at its end. */
function positionOf({ extent }: Domain, value: number) {
	return `${scaleLinear([-extent, extent], [0, 100]).clamp(true)(value)}%`;
}
