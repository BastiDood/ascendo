import type { Interval, Verdict } from '@ascendo/core';
import { DOT } from '@ascendo/ui/charts.tsx';
import { formatChange, formatRate } from '@ascendo/ui/format.ts';
import { Popover } from '@ascendo/ui/popover.tsx';
import { cn } from 'cn';

import { positionOf, type Domain } from './domain.ts';
import { VERDICT_TONE } from './tone.ts';

interface IntervalPlotProps {
	readonly domain: Domain;
	readonly margin: number;
	readonly interval: Interval | undefined;
	readonly estimate: number | undefined;
	readonly verdict: Verdict;
	readonly confidence: number;
}

/**
 * A forest plot row. Gridlines continue the ticks of the axis through the row, a stronger line marks
 * no change, and a dashed line marks the floor. A capped bar spans the confidence interval of the
 * change. A dot marks its estimate. The estimate labels its dot. Each bound labels its cap.
 */
export function IntervalPlot({
	domain,
	margin,
	interval,
	estimate,
	verdict,
	confidence,
}: IntervalPlotProps) {
	const { fill } = VERDICT_TONE[verdict];
	const floor = positionOf(domain, -margin);
	return (
		<div class="relative h-11 w-full min-w-64">
			{ticksOf(domain).map(tick => (
				<div
					class={cn(
						'absolute inset-y-0 w-px',
						tick === 0 ? 'bg-foreground/50' : 'bg-border',
					)}
					style={{ left: positionOf(domain, tick) }}
				/>
			))}
			<div class="absolute inset-y-0 left-0 bg-loss/5" style={{ width: floor }} />
			<div
				class="absolute inset-y-1.5 border-l-2 border-dashed border-loss"
				style={{ left: floor }}
				title={`The floor is ${formatChange(-margin)}. The whole interval must lie above it.`}
			/>
			{typeof interval === 'undefined' ? null : (
				<div
					class="absolute inset-y-0"
					style={{
						left: positionOf(domain, interval.lower),
						width: `calc(${positionOf(domain, interval.upper)} - ${positionOf(domain, interval.lower)})`,
					}}
					title={`The change lies between ${formatChange(interval.lower)} and ${formatChange(interval.upper)} with ${formatRate(confidence)} confidence.`}
				>
					<IntervalBar fill={fill} />
					<span class="absolute top-1/2 right-full mr-1 -translate-y-1/2 rounded-sm bg-card px-0.5 py-px text-xs leading-none text-muted-foreground">
						{formatChange(interval.lower)}
					</span>
					<span class="absolute top-1/2 left-full ml-1 -translate-y-1/2 rounded-sm bg-card px-0.5 py-px text-xs leading-none text-muted-foreground">
						{formatChange(interval.upper)}
					</span>
				</div>
			)}
			{typeof estimate === 'undefined' ? null : (
				<>
					<div
						class={cn(
							'absolute top-1/2 size-3.5 -translate-1/2 rounded-full ring-2 ring-card',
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

/** What each mark of the interval plots means. It sits under their table. */
export function IntervalKey({ confidence }: { confidence: number }) {
	return (
		<span class="flex items-center gap-4 text-xs text-muted-foreground">
			<span class="flex items-center gap-1.5">
				<span class={DOT.reference} />
				From
			</span>
			<span class="flex items-center gap-1.5">
				<span class={DOT.subject} />
				To
			</span>
			<span class="flex items-center gap-1.5">
				<span class="size-2.5 rounded-full bg-muted-foreground" />
				Estimate
			</span>
			<Popover
				id="interval-method"
				label={`Explain how the report builds the ${formatRate(confidence)} confidence interval.`}
				class="flex items-center gap-1.5 underline decoration-muted-foreground decoration-dotted underline-offset-4 hover:text-foreground"
				trigger={
					<>
						<span class="relative h-3 w-6">
							<IntervalBar fill="bg-muted-foreground" />
						</span>
						{formatRate(confidence)} Confidence Interval
					</>
				}
			>
				<IntervalMethod confidence={confidence} />
			</Popover>
			<span class="flex items-center gap-1.5">
				<span class="h-3 border-l-2 border-dashed border-loss" />
				Floor
			</span>
			<span class="flex items-center gap-1.5">
				<span class="h-3 w-px bg-foreground/50" />
				No Change
			</span>
		</span>
	);
}

/** How the report builds the interval of a change: the union of two intervals at the confidence of the report. */
function IntervalMethod({ confidence }: { confidence: number }) {
	return (
		<div class="w-104 max-w-full space-y-3 text-sm whitespace-normal">
			<p class="font-semibold">{formatRate(confidence)} Confidence Interval</p>
			<p class="text-muted-foreground">
				The bar spans the union of two {formatRate(confidence)} intervals of the change. The
				report clips it to ±100%.
			</p>
			<dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
				<dt class="font-medium">
					Paired <i>t</i>
				</dt>
				<dd class="text-muted-foreground">
					Over the differences of the cases. It measures how much the cases disagree.
				</dd>
				<dt class="font-medium">Newcombe</dt>
				<dd class="text-muted-foreground">
					Over the pooled runs of each condition. It measures the sampling of the runs. It
					stays wide at 0% and 100%.
				</dd>
			</dl>
			<p class="text-muted-foreground">
				The union keeps a verdict from claiming more than either interval supports.
			</p>
		</div>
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

/** A capped bar across its box as the interval plots and their key draw it. */
function IntervalBar({ fill }: { fill: string }) {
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

/** Where a tick label sits on its tick: the labels at the ends stay inside the axis. */
function anchorOf({ extent }: Domain, tick: number) {
	if (tick === -extent) return '';
	return tick === extent ? '-translate-x-full' : '-translate-x-1/2';
}

/** The ticks of the axis: every 25 points, or every 50 on a wide axis. */
function ticksOf({ extent }: Domain) {
	const step = extent > 1 ? 0.5 : 0.25;
	return Array.from({ length: (2 * extent) / step + 1 }, (_, index) => index * step - extent);
}
