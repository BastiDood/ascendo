import { formatChange, formatRate } from '@ascendo/format';
import { scaleLinear } from 'd3-scale';
import { For, Show } from 'solid-js';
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

/** A change with its confidence interval. */
export interface EstimatedChange {
	/** Absent when nothing measured one side. */
	readonly estimate?: number;
	readonly interval: Interval;
}

interface IntervalPlotProps {
	readonly domain: Domain;
	/** The change that the whole interval must lie above. */
	readonly floor: number;
	/** Absent without a measurement. */
	readonly change: EstimatedChange | undefined;
	/** The color of the bar and the dot, such as `text-gain`. */
	readonly fill: string;
	readonly confidence: number;
}

/**
 * A forest plot row. Gridlines continue the ticks of the axis through the row. A stronger line marks
 * no change. A dashed line marks the floor. A capped bar spans the confidence interval of the change.
 * A collapsed interval shows only the estimate and its dot.
 */
export function IntervalPlot({ domain, floor, change, fill, confidence }: IntervalPlotProps) {
	const { position, ticks } = axisOf(domain);
	const at = position(floor);
	return (
		<div class="h-10 w-full min-w-0 text-xs">
			<svg class="size-full overflow-visible" dominant-baseline="central">
				<For each={ticks}>
					{tick => {
						const x = position(tick);
						return (
							<line
								x1={x}
								x2={x}
								y2="100%"
								class={tick === 0 ? 'stroke-foreground/50' : 'stroke-border'}
							/>
						);
					}}
				</For>
				<rect width={at} height="100%" class="fill-loss/5" />
				<line
					x1={at}
					x2={at}
					y1="15%"
					y2="85%"
					stroke-dasharray="6 4"
					class="stroke-loss stroke-2"
				>
					<title>
						The floor is {formatChange(floor)}. The whole interval must lie above it.
					</title>
				</line>
				<Show when={change} keyed>
					{({ interval: { lower, upper } }) => {
						if (lower === upper) return null;

						const start = position(lower);
						const end = position(upper);
						const low = formatChange(lower);
						const high = formatChange(upper);
						return (
							<g>
								<title>
									The change lies between {low} and {high} with{' '}
									{formatRate(confidence)} confidence.
								</title>
								<IntervalBar fill={fill} start={start} end={end} />
								<g class="fill-muted-foreground stroke-card stroke-4 [paint-order:stroke]">
									<text x={start} y="50%" dx="-9" text-anchor="end">
										{low}
									</text>
									<text x={end} y="50%" dx="9">
										{high}
									</text>
								</g>
							</g>
						);
					}}
				</Show>
				<Show when={change} keyed>
					{({ estimate }) => {
						if (typeof estimate === 'undefined') return null;

						const x = position(estimate);
						const label = formatChange(estimate);
						return (
							<g class={fill}>
								<title>The estimated change is {label}.</title>
								<circle
									cx={x}
									cy="50%"
									r="7"
									class="fill-current stroke-card stroke-2"
								/>
								<text
									x={x}
									y="17.5%"
									text-anchor="middle"
									class="fill-foreground stroke-card stroke-4 font-semibold [paint-order:stroke]"
								>
									{label}
								</text>
							</g>
						);
					}}
				</Show>
			</svg>
		</div>
	);
}

/** The interval and its caps share a color. The key spans its entire drawing. */
export function IntervalBar({
	fill,
	start = '0%',
	end = '100%',
}: {
	readonly fill: string;
	readonly start?: string;
	readonly end?: string;
}) {
	return (
		<g class={fill} fill="currentColor">
			<line x1={start} x2={end} y1="50%" y2="50%" stroke="currentColor" stroke-width="6" />
			<rect x={start} y="50%" width="2" height="12" transform="translate(-1 -6)" />
			<rect x={end} y="50%" width="2" height="12" transform="translate(-1 -6)" />
		</g>
	);
}

/** The tick labels over the interval plots of a table. A narrow axis labels every other tick of a long scale. */
export function IntervalAxis({ domain }: { domain: Domain }) {
	const { position, ticks } = axisOf(domain);
	return (
		<div class="@container h-4 w-full min-w-0 text-xs text-muted-foreground">
			<svg
				class="size-full overflow-visible fill-current"
				dominant-baseline="central"
				text-anchor="middle"
			>
				<For each={ticks}>
					{(tick, index) => (
						<text
							x={position(tick)}
							y="50%"
							class={cn('first:[text-anchor:start] last:[text-anchor:end]', {
								'@max-md:hidden': ticks.length > 7 && index() % 2 === 1,
							})}
						>
							{formatChange(tick)}
						</text>
					)}
				</For>
			</svg>
		</div>
	);
}

/** The ticks of the axis: every 25 points, or every 50 on a wide axis. */
function axisOf({ extent }: Domain) {
	const step = extent > 1 ? 0.5 : 0.25;
	const ticks = Array.from(
		{ length: (2 * extent) / step + 1 },
		(_, index) => index * step - extent,
	);
	const position = scaleLinear([-extent, extent], ['0%', '100%']).clamp(true);
	return { ticks, position };
}
