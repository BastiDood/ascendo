import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import { cx, tv } from 'tailwind-variants/lite';

import { positionOf, type Axis } from './axis.ts';

/** Where a value of each axis sits in the plot area as a percentage of its width or of its height from the top. */
export interface Scales {
	readonly x: (value: number) => number;
	readonly y: (value: number) => number;
}

export const PANEL_GRID =
	'@container grid w-full grid-cols-[auto_auto_minmax(0,1fr)] gap-x-2 gap-y-1 text-xs';

const gridLine = tv({
	variants: {
		axis: { x: 'w-px', y: 'h-px' },
		highlight: { true: 'bg-foreground/50', false: 'bg-border' },
	},
});

interface PanelProps {
	/** Absent where a grid of panels titles its columns instead. */
	readonly title?: JSX.Element;
	/** What the panel plots as a sentence for assistive technology. */
	readonly label: string;
	/** Its ticks run evenly from one end of its domain to the other. */
	readonly x: Axis;
	/** Its ticks run evenly from one end of its domain to the other. */
	readonly y: Axis;
	readonly xLabel: JSX.Element;
	/** What the y axis measures, when the title does not say it. */
	readonly yLabel?: string;
	/** A tick of either axis that marks no change gets a stronger line. */
	readonly zero?: true;
	/** The marks, which sit at their values on the scales. */
	readonly marks: (scales: Scales) => JSX.Element;
	/** The marks of a scatter plot, each of which a hover or a focus explains in a card of its own. */
	readonly points?: readonly PlotPoint[];
	/** The anchor of the plot area for a shared column overlay. */
	readonly plotClass?: string;
}

/** A mark that opens a card on hover or focus. */
export interface PlotPoint {
	readonly x: number;
	readonly y: number;
	/** What the card says as a sentence for assistive technology. */
	readonly label: string;
	readonly card: JSX.Element;
}

/**
 * A panel of one plot that fills the width it gets. A grid lays out the label of the y axis, its
 * ticks, the plot area, and the ticks and the label of the x axis, so that each takes the room of
 * its text. The ticks of an axis run evenly across it. Flex rows therefore space their labels and
 * their gridlines. The plot area stacks its layers in one cell. Only the marks sit at their values.
 * Each point gets a target over its mark. The target opens its card on hover
 * or focus without a script.
 */
export function Panel({
	title,
	label,
	x,
	y,
	xLabel,
	yLabel,
	zero,
	marks,
	points,
	plotClass,
}: PanelProps) {
	// The y axis grows upward. A position counts from the top.
	const scales = {
		x: positionOf.bind(null, x),
		y: (value: number) => 100 - positionOf(y, value),
	} satisfies Scales;
	const rows = y.ticks.toReversed();
	return (
		<figure aria-label={label} class={cx(PANEL_GRID, 'pr-3')}>
			<Show when={typeof title !== 'undefined'}>
				<figcaption class="col-start-3">
					<h3 class="flex items-baseline justify-center gap-2 text-sm font-medium">
						{title}
					</h3>
				</figcaption>
			</Show>
			<span class="col-start-1 flex rotate-180 items-center justify-center text-muted-foreground [writing-mode:vertical-rl]">
				{yLabel}
			</span>
			<span class="col-start-2 flex flex-col items-end justify-between text-muted-foreground">
				<For each={rows}>
					{tick => (
						<span class="flex h-0 items-center whitespace-nowrap">
							{y.format(tick)}
						</span>
					)}
				</For>
			</span>
			<div
				class={cx(
					'col-start-3 grid h-[clamp(11rem,50cqi,14rem)] grid-cols-1 grid-rows-1 *:col-start-1 *:row-start-1',
					plotClass,
				)}
			>
				<span class="flex flex-col justify-between">
					<For each={rows}>
						{tick => (
							<span
								class={gridLine({
									axis: 'y',
									highlight: zero === true && tick === 0,
								})}
							/>
						)}
					</For>
				</span>
				<span class="flex justify-between">
					<For each={x.ticks}>
						{tick => (
							<span
								class={gridLine({
									axis: 'x',
									highlight: zero === true && tick === 0,
								})}
							/>
						)}
					</For>
				</span>
				{marks(scales)}
				<For each={points}>
					{({ x, y, label, card }) => (
						<PointCard left={scales.x(x)} top={scales.y(y)} label={label} card={card} />
					)}
				</For>
			</div>
			<span class="col-start-3 flex justify-between text-muted-foreground">
				<For each={x.ticks}>
					{tick => (
						<span class="flex w-0 justify-center whitespace-nowrap last:translate-x-3 last:justify-end">
							<span class="min-w-6 shrink-0 text-center">{x.format(tick)}</span>
						</span>
					)}
				</For>
			</span>
			<span class="col-start-3 text-center text-muted-foreground">{xLabel}</span>
		</figure>
	);
}

const TARGET_LAYER = 'pointer-events-none size-full overflow-visible hover:z-10 focus-within:z-10';
const CARD_LAYER = 'invisible overflow-visible peer-hover:visible peer-focus-visible:visible';
export const cardStyle = tv({
	base: 'block w-max max-w-full rounded-md border bg-popover px-2.5 py-2 text-left text-xs wrap-anywhere shadow-md',
	variants: {
		side: {
			above: '-translate-x-[var(--point,50%)] -mt-3 -translate-y-full',
			below: '-translate-x-[var(--point,50%)] translate-y-3',
		},
	},
});

interface PointCardProps extends Pick<PlotPoint, 'label' | 'card'> {
	readonly left: number;
	readonly top: number;
}

/** Match the fraction across the card to the point on the plot. Without typed attr() the card centers. */
function PointCard({ left, top, label, card }: PointCardProps) {
	const x = `${left}%`;
	const y = `${top}%`;
	return (
		<svg class={TARGET_LAYER}>
			<circle
				tabindex="0"
				aria-label={label}
				cx={x}
				cy={y}
				r="8"
				class="peer pointer-events-auto fill-transparent stroke-2 outline-none hover:stroke-foreground focus-visible:stroke-foreground"
			/>
			<circle
				cx={x}
				cy={y}
				r="4"
				class="fill-foreground/35 stroke-foreground/60 peer-hover:fill-foreground peer-hover:stroke-card peer-focus-visible:fill-foreground peer-focus-visible:stroke-card"
			/>
			<foreignObject
				x={x}
				y={y}
				width="100%"
				height="100%"
				class={cx(
					CARD_LAYER,
					'[--point:attr(x_type(<percentage>))] not-supports-[x:attr(x_type(<percentage>))]:[x:50%]',
				)}
			>
				<span class={cardStyle({ side: top < 50 ? 'below' : 'above' })}>{card}</span>
			</foreignObject>
		</svg>
	);
}
